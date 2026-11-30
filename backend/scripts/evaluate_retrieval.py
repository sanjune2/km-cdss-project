"""Offline, read-only retrieval evaluation. Never calls the context LLM or DB.

Case JSONL is private input. Source anchors are non-exhaustive. This command
intentionally requires an explicit context-proxy flag to prevent interpreting
ranking measurements as end-to-end patient/context accuracy.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from types import ModuleType

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from ai.search_evaluation import validate_cases, metrics, paired, weighted_fusion
from ai_rrf import rank_keywords, fuse_rrf
from ai_semantic import search_semantic
from ai.symptom_context import find_mentions
from ai.runtime import load_runtime, diseases_for
from scripts.load_search_data import read_jsonl


def archived_runtime(ref):
    """Load trusted Git snapshots without checking out or changing the branch."""
    repo=Path(__file__).resolve().parents[2]
    def git(*args):
        return subprocess.check_output(['git','-C',str(repo),*args]).decode('utf-8')
    commit=git('rev-parse','--verify','--end-of-options',ref+'^{commit}').strip()
    hashes={}
    def module(name):
        source=git('show',f'{commit}:backend/{name}.py')
        hashes[name]=hashlib.sha256(source.encode()).hexdigest()
        obj=ModuleType('ai._evaluation_archived_'+name.replace('/','_'))
        obj.__package__='ai'
        exec(compile(source,f'<{commit}:backend/{name}.py>','exec'),obj.__dict__)
        return obj
    runtime=module('ai/runtime')
    runtime.search_semantic=module('ai_semantic').search_semantic
    runtime.fuse_rrf=module('ai_rrf').fuse_rrf
    return runtime,{'commit':commit,'source_sha256':hashes}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data-root',type=Path,required=True)
    parser.add_argument('--cases',type=Path,required=True)
    parser.add_argument('--output',type=Path,required=True,
                        help='Private output directory; contains queries and source excerpts.')
    parser.add_argument('--partition',help='Only this split; group leakage is validated before filtering.')
    parser.add_argument('--before-ref',help='Trusted Git revision to execute for exact archived comparison.')
    parser.add_argument('--fixed-query-context-proxy',action='store_true',required=True,
                        help='Explicitly acknowledge bypassing patient-context extraction.')
    parser.add_argument('--allow-existing-output',action='store_true',
                        help='Permit an intentional rerun; original runs should be retained.')
    args=parser.parse_args()
    if args.output.exists() and any(args.output.iterdir()) and not args.allow_existing_output:
        parser.error('Output is not empty; use a fresh directory to preserve comparison records.')
    import torch
    torch.set_num_threads(2)
    data=load_runtime(args.data_root.resolve())  # Validates links, vectors, originals.
    cases=read_jsonl(args.cases)
    validate_cases(cases,{r['DIS_UNIQN'] for r in data['diseases']})
    if args.partition:
        cases=[c for c in cases if c.get('split')==args.partition]
    if not cases:
        parser.error('No cases selected.')
    baseline,baseline_manifest=archived_runtime(args.before_ref) if args.before_ref else (None,None)
    rankings={p:{} for p in ['legacy_alphabetic','current']+[f'weight-{w}' for w in (0,.25,.5,.75,1)]}
    if baseline is not None:
        rankings['before_snapshot']={}
    details=[]
    source_checks=missing=0
    for case in cases:
        query=case['query']
        vector=data['embedder'].encode_query(query)
        terms=list(dict.fromkeys(m['term'] for m in find_mentions(query,data['keywords'])))
        semantic=search_semantic(vector,data['diseases'],data['chunks'],data['matrix'])
        kids,kranks=rank_keywords(terms,data['keywords'],data['diseases'])
        names={r['DIS_UNIQN']:r['ATT_DIS_NM'] for r in data['diseases']}
        # Rebuild the pre-fix keyword path before its cutoff (not from top30 new kids).
        oldkids=sorted({r['DIS_UNIQN'] for r in data['keywords'] if r['term'].strip() in terms},
                       key=lambda i:(names[i],i))[:30]
        # Archived semantic implementation admitted all cosine scores. This
        # diagnostic comparator is labeled as an alphabetic ablation, not an
        # exact historical snapshot. Use Git snapshots for audited before/after.
        ranking=fuse_rrf(oldkids,[r['id'] for r in semantic],data['diseases'])
        case_id=case['case_id']
        rankings['legacy_alphabetic'][case_id]=[r['id'] for r in ranking]
        rankings['current'][case_id]=[r['id'] for r in fuse_rrf(kids,[r['id'] for r in semantic],data['diseases'],keyword_ranks=kranks)]
        for w in (0,.25,.5,.75,1):
            rankings[f'weight-{w}'][case_id]=weighted_fusion(kids,kranks,[r['id'] for r in semantic],data['diseases'],w)
        assert rankings['weight-1'][case_id]==rankings['current'][case_id]
        class FixedEmbedder:
            def encode_query(self,text): return vector
        current=diseases_for(query,{**data,'embedder':FixedEmbedder()},
            {'affirmedTerms':terms,'searchTerms':[query]})
        if baseline is not None:
            archived=baseline.diseases_for(query,{**data,'embedder':FixedEmbedder()},
                {'affirmedTerms':terms,'searchTerms':[query]})
            rankings['before_snapshot'][case_id]=[r['id'] for r in archived]
        assert [r['id'] for r in current]==rankings['current'][case_id]
        for row in current[:3]:
            source_checks+=len(row['_sources'])
            missing+=not bool(row['_sources'])
        details.append({'case_id':case_id,'query':query,'fixed_terms':terms,
            'expected_candidate_ids':case.get('expected_candidate_ids'),
            'rankings':{p:rs[case_id] for p,rs in rankings.items()},
            'top3_sources':[r['_sources'] for r in current[:3]]})
    output={'dataset_sha256':hashlib.sha256(args.cases.read_bytes()).hexdigest(),
        'data_version':data['version'],'versions':data['versions'],
        'baseline_snapshot':baseline_manifest,
        'context_model_run':False,'clinical_accuracy_claim':False,
        'independent_holdout_claim':False,'context_mode':'whole-query proxy with registered mentions',
        'limitations':['Source anchors are non-exhaustive; use Hit@k and anchor MRR only.',
                      'Keyword/context assertions are not judged by this run.',
                      'legacy_alphabetic is an ablation, not an exact archived runtime.'],
        'metrics':{p:metrics(cases,rs) for p,rs in rankings.items()},
        'paired':paired(cases,rankings['legacy_alphabetic'],rankings['current']),
        'archived_paired':paired(cases,rankings['before_snapshot'],rankings['current']) if baseline else None,
        'top3_verified_sources':source_checks,'top3_missing_sources':missing}
    args.output.mkdir(parents=True,exist_ok=True)
    (args.output/'summary.json').write_text(json.dumps(output,ensure_ascii=False,indent=2),encoding='utf-8')
    (args.output/'cases.private.json').write_text(json.dumps(details,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({'evaluated':output['metrics']['current']['evaluated'],
                      'unresolved':output['metrics']['current']['unresolved'],
                      'current':output['metrics']['current'],'missing_sources':missing},ensure_ascii=False))


if __name__=='__main__': main()
