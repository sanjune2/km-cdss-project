import hashlib
import unittest
from unittest.mock import Mock

import numpy as np
from ai.runtime import diseases_for
from ai.search_evaluation import validate_cases, metrics, paired, weighted_fusion
from ai_semantic import search_semantic
from ai_rrf import rank_keywords, fuse_rrf


class EvaluationTests(unittest.TestCase):
    def test_unknown_labels_do_not_count_as_wrong_or_negative(self):
        cases=[{'case_id':'a','expected_candidate_ids':[1]},
               {'case_id':'b','expected_candidate_ids':None},
               {'case_id':'c','expected_candidate_ids':[2,3]}]
        result=metrics(cases,{'a':[4,1],'b':[],'c':[3]})
        self.assertEqual(result['evaluated'],2)
        self.assertEqual(result['unresolved'],1)
        self.assertEqual(result['hit@1']['rate'],0.5)
        self.assertEqual(result['hit@3']['rate'],1)
        self.assertEqual(result['anchor_mrr'],0.75)

    def test_missing_output_is_execution_failure(self):
        with self.assertRaises(ValueError):
            metrics([{'case_id':'a','expected_candidate_ids':None}],{})

    def test_duplicate_ranks_and_empty_anchors_are_rejected(self):
        for labels,ranking in (([],[]),([1],[1,1])):
            with self.subTest(labels=labels), self.assertRaises(ValueError):
                metrics([{'case_id':'a','expected_candidate_ids':labels}],{'a':ranking})

    def test_source_group_leakage_is_rejected(self):
        cases=[dict(case_id=str(i),query='fictional symptom',expected_candidate_ids=[1],
                    source_group='source-1',split=split) for i,split in enumerate(['dev','test'])]
        with self.assertRaises(ValueError): validate_cases(cases,{1})

    def test_fake_gold_invalid_ids_and_duplicate_cases_are_rejected(self):
        base=dict(case_id='a',query='fictional symptom',expected_candidate_ids=[1])
        for cases in ([base,base],[{**base,'expected_candidate_ids':[True]}],
                      [{**base,'label_type':'clinical_gold','expert_reviewed':False}]):
            with self.subTest(cases=cases), self.assertRaises(ValueError): validate_cases(cases,{1})

    def test_paired_comparison_keeps_regressions_and_missing_anchors(self):
        cases=[dict(case_id=i,expected_candidate_ids=[1]) for i in ['a','b','c']]
        result=paired(cases,{'a':[2,1],'b':[1],'c':[]},{'a':[1],'b':[],'c':[]})
        self.assertEqual((result['improved'],result['regressed'],result['unchanged']),(1,1,1))

    def test_weight_one_is_exactly_current_fusion(self):
        diseases=[{'DIS_UNIQN':i,'ATT_DIS_NM':str(i)} for i in range(1,5)]
        ids,ranks=rank_keywords(['x'],[{'term':'x','DIS_UNIQN':i} for i in (1,3)],diseases)
        expected=[r['id'] for r in fuse_rrf(ids,[4,2,3,1],diseases,keyword_ranks=ranks)]
        self.assertEqual(weighted_fusion(ids,ranks,[4,2,3,1],diseases,1),expected)
        self.assertEqual(weighted_fusion(ids,ranks,[4,2,3,1],diseases,0),[4,2,3,1])
        for weight in [float('nan'),float('inf'),-1,True]:
            with self.subTest(weight=weight),self.assertRaises(ValueError):
                weighted_fusion(ids,ranks,[1],diseases,weight)


class EvidenceCutoffTests(unittest.TestCase):
    def fixture(self):
        diseases=[]; chunks=[]; matrix=np.zeros((31,384))
        for index in range(31):
            item_id=index+1
            text=f'fictional source {item_id}'
            source={'file':'fictional.xlsx','file_sha256':'a'*64,'sheet':'S','row':item_id,
                    'cells':{'ATT_DIS_CONT':f'D{item_id}'}}
            diseases.append({'DIS_UNIQN':item_id,'ATT_DIS_NM':str(item_id),'source':source,
                'ATT_DIS_CONT':text,'semantic_text':text,'semantic_field_origin':f'S!D{item_id}'})
            chunks.append({'chunk_id':str(item_id),'entity_type':'disease','entity_id':item_id,
                'embedding_row':index,'source_start':0,'source_end':len(text),'text':text,'source':source,
                'original_text_sha256':hashlib.sha256(text.encode()).hexdigest()})
            matrix[index,0]=1 if index<30 else 0.1
            matrix[index,1]=0 if index<30 else 1
        query=np.zeros(384);query[0]=1
        return dict(diseases=diseases,chunks=chunks,matrix=matrix,
                    keywords=[{'term':'fictional symptom','DIS_UNIQN':31}],
                    embedder=Mock(encode_query=Mock(return_value=query)))

    def test_keyword_candidate_keeps_own_source_outside_semantic_top30(self):
        data=self.fixture()
        result=diseases_for('fictional symptom',data,{'affirmedTerms':['fictional symptom'],'searchTerms':['fictional symptom']})
        row=next(r for r in result if r['id']==31)
        self.assertTrue(row['evidence'])
        self.assertEqual(row['evidence'][0]['itemId'],31)
        self.assertEqual(row['_trace']['semantic'],None)
        self.assertEqual(row['_trace']['evidenceChunkId'],'31')
        self.assertEqual(row['_trace']['evidenceSelection'],'OWN_DISEASE_OUTSIDE_SEMANTIC_TOP30')
        # Extra evidence candidates must not be promoted into the semantic path.
        kids,kranks=rank_keywords(['fictional symptom'],data['keywords'],data['diseases'])
        sem=search_semantic(data['embedder'].encode_query('x'),data['diseases'],data['chunks'],data['matrix'])
        expected=fuse_rrf(kids,[r['id'] for r in sem],data['diseases'],keyword_ranks=kranks)
        self.assertEqual([(r['id'],r['score']) for r in result],[(r['id'],r['score']) for r in expected])

    def test_evidence_still_rejects_corrupted_original(self):
        data=self.fixture();data['chunks'][-1]['original_text_sha256']='bad'
        with self.assertRaises(ValueError):
            diseases_for('fictional symptom',data,{'affirmedTerms':['fictional symptom'],'searchTerms':['fictional symptom']})

    def test_candidate_limit_validation_and_default_cap(self):
        data=self.fixture();q=data['embedder'].encode_query('x')
        for limit in (0,-1,True,1.2):
            with self.subTest(limit=limit), self.assertRaises(ValueError):
                search_semantic(q,data['diseases'],data['chunks'],data['matrix'],candidate_limit=limit)
        self.assertEqual(len(search_semantic(q,data['diseases'],data['chunks'],data['matrix'])),30)
        self.assertEqual(len(search_semantic(q,data['diseases'],data['chunks'],data['matrix'],candidate_limit=None)),31)


if __name__=='__main__': unittest.main()
