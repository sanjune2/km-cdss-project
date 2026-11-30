import sys
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ai import explanations as e
from ai.runtime import diseases_for
from ai.symptom_context import analyze_symptoms, ContextInputError
from ai_rrf import rank_keywords, fuse_rrf
from ai_semantic import search_semantic


class AccuracyGuards(unittest.TestCase):
    def test_keyword_evidence_weight_is_invariant_under_rename(self):
        diseases = [{'DIS_UNIQN':1,'ATT_DIS_NM':'가'}, {'DIS_UNIQN':2,'ATT_DIS_NM':'나'}]
        keywords = [{'term':'기침','DIS_UNIQN':i} for i in (1,2)]
        ids, ranks = rank_keywords(['기침'], keywords, diseases)
        first = {r['id']:r['score'] for r in fuse_rrf(ids, [], diseases, keyword_ranks=ranks)}
        diseases[0]['ATT_DIS_NM'] = '하'
        ids, ranks = rank_keywords(['기침'], keywords, diseases)
        second = {r['id']:r['score'] for r in fuse_rrf(ids, [], diseases, keyword_ranks=ranks)}
        self.assertEqual(first, second)
        self.assertEqual(first[1], first[2])

    def test_keyword_multiple_distinct_matches_beat_duplicate_rows(self):
        diseases=[{'DIS_UNIQN':i,'ATT_DIS_NM':str(i)} for i in (1,2,3)]
        keywords=[{'term':'기침','DIS_UNIQN':i} for i in (1,2,3)]
        keywords += [{'term':'열','DIS_UNIQN':2}, {'term':'기침','DIS_UNIQN':1}]*3
        ids,ranks=rank_keywords(['기침','열'],keywords,diseases)
        self.assertEqual(ids[0],2)
        self.assertEqual(ranks[1],ranks[3])

    def test_nonpositive_semantic_scores_do_not_create_candidates(self):
        q=np.zeros(384); q[0]=1
        matrix=np.zeros((3,384)); matrix[0,0]=-1; matrix[1,1]=1; matrix[2,0]=1
        diseases=[{'DIS_UNIQN':i,'ATT_DIS_NM':str(i)} for i in (1,2,3)]
        chunks=[{'chunk_id':str(i),'entity_type':'disease','entity_id':i,'embedding_row':i-1} for i in (1,2,3)]
        self.assertEqual([r['id'] for r in search_semantic(q,diseases,chunks,matrix)],[3])

    def test_over_budget_is_input_error_before_model_call(self):
        with patch('ai.explanations.complete_json') as model:
            for value in ['x'*513, '기침 '*13]:
                with self.subTest(value=value),self.assertRaises(ContextInputError):
                    analyze_symptoms(value, {'keywords':[{'term':'기침'}]})
            model.assert_not_called()

    def test_model_outage_differs_from_valid_negation(self):
        data={'keywords':[{'term':'기침'}]}
        negated=analyze_symptoms('기침은 없어요.',data)
        with patch('ai.explanations.complete_json',side_effect=OSError('synthetic')):
            failed=analyze_symptoms('기침이 지속됩니다.',data)
        self.assertEqual(negated['status'],'ASSESSED')
        self.assertEqual(failed['status'],'UNAVAILABLE')
        self.assertEqual(failed['searchTerms'],[])

    def test_additional_unclear_spans_require_review(self):
        rows=[{'sourceText':'가래','context':'PATIENT_SYMPTOM','assertion':'UNASSESSED',
               'experiencer':'UNSPECIFIED','temporality':'UNSPECIFIED'},
              {'sourceText':'기침','context':'PATIENT_SYMPTOM','assertion':'AFFIRMED',
               'experiencer':'SELF','temporality':'CURRENT'}]
        with patch('ai.explanations.complete_json',return_value=({'decisions':[],'additionalSymptoms':rows},{})):
            result=analyze_symptoms('기침과 가래를 확인합니다.',{'keywords':[]})
        self.assertTrue(result['reviewRequired'])
        self.assertEqual(result['status'],'REVIEW_REQUIRED')
        self.assertEqual(result['searchTerms'],['기침'])
        self.assertTrue(result['message'])

    def test_patient_specific_explanation_bypasses_shared_cache(self):
        payload={'candidateId':1,'sources':{'s':'가래를 기록함'},'symptoms':['가래']}
        generated={'candidateId':1,'unexplainedSymptoms':[], 'sentences':[{
            'sentenceNo':1,'text':'가래를 언급합니다.','references':[{'sourceId':'s','quote':'가래'}]}]}
        e._completion_cache.clear()
        self.addCleanup(e._completion_cache.clear)
        with patch.object(e,'complete_json',return_value=(generated,{})) as model:
            e.chat(e.GENERATION,payload,use_cache=False)
            e.chat(e.GENERATION,payload,use_cache=False)
        self.assertEqual(model.call_count,2)
        self.assertEqual(len(e._completion_cache),0)
