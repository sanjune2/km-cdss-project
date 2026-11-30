"""Retrieval-only measurements for non-exhaustive source correspondence labels.

No clinical accuracy, precision or full recall is inferred from anchor labels.
Patient context extraction must be evaluated separately from this module.
"""
import math
from collections import Counter


def validate_cases(cases, valid_ids):
    seen, group_splits = set(), {}
    for case in cases:
        case_id = case['case_id']
        if not isinstance(case_id, str) or not case_id.strip() or case_id in seen:
            raise ValueError('Case IDs must be nonempty and unique.')
        seen.add(case_id)
        if not isinstance(case['query'], str) or not case['query'].strip():
            raise ValueError(f'{case_id}: empty query.')
        expected = case.get('expected_candidate_ids')
        if expected is not None:
            if (not isinstance(expected, list) or not expected or
                    any(type(i) is not int or i not in valid_ids for i in expected) or
                    len(set(expected)) != len(expected)):
                raise ValueError(f'{case_id}: invalid source anchors; unknown is null, never [].')
        if case.get('expert_reviewed') is not True and case.get('label_type') == 'clinical_gold':
            raise ValueError('Unreviewed labels cannot be clinical gold.')
        group, split = case.get('source_group'), case.get('split')
        if group is not None:
            if not isinstance(group, str) or not group or not isinstance(split, str) or not split:
                raise ValueError('Grouped cases require a nonempty group and split.')
            if group in group_splits and group_splits[group] != split:
                raise ValueError(f'Source group {group} crosses partitions.')
            group_splits[group] = split


def anchor_rank(expected, retrieved):
    if len(retrieved) != len(set(retrieved)):
        raise ValueError('Duplicate retrieved IDs make ranks ambiguous.')
    if expected is None:
        return None
    if not expected:
        raise ValueError('Empty anchors cannot be scored as a negative case.')
    return next((i for i, item_id in enumerate(retrieved, 1) if item_id in expected), None)


def metrics(cases, rankings):
    counts = Counter()
    reciprocal_sum = 0.0
    for case in cases:
        expected = case.get('expected_candidate_ids')
        # Missing output is an execution failure, including for unresolved cases.
        if case['case_id'] not in rankings:
            raise ValueError(f"Missing output: {case['case_id']}")
        rank = anchor_rank(expected, rankings[case['case_id']])
        if expected is None:
            counts['unresolved'] += 1
            continue
        counts['evaluated'] += 1
        if rank is not None:
            reciprocal_sum += 1 / rank
            counts['returned_anchor'] += 1
            for k in (1, 3, 5):
                counts[f'hit@{k}'] += rank <= k
    n = counts['evaluated']
    return {'total':len(cases), 'evaluated':n, 'unresolved':counts['unresolved'],
            **{f'hit@{k}': {'count':counts[f'hit@{k}'], 'rate':counts[f'hit@{k}']/n if n else None}
               for k in (1, 3, 5)},
            'anchor_mrr':reciprocal_sum/n if n else None,
            'returned_anchor':counts['returned_anchor']}


def paired(cases, before, after):
    counts = Counter()
    changed = []
    for case in cases:
        expected = case.get('expected_candidate_ids')
        if expected is None:
            continue
        a, b = (anchor_rank(expected, result[case['case_id']]) for result in (before, after))
        old, new = a if a is not None else math.inf, b if b is not None else math.inf
        outcome = 'improved' if new < old else 'regressed' if new > old else 'unchanged'
        counts[outcome] += 1
        if outcome != 'unchanged':
            changed.append({'case_id':case['case_id'], 'before_rank':a,'after_rank':b,'outcome':outcome})
    return {**{key:counts[key] for key in ('improved','regressed','unchanged')},'changes':changed}


def weighted_fusion(keyword_ids, keyword_ranks, semantic_ids, diseases, keyword_weight):
    """Experimental ablation only; production policy is selected separately."""
    from fractions import Fraction
    from ai_rrf import RRF_K
    if type(keyword_weight) not in (int, float) or not math.isfinite(keyword_weight) or not 0 <= keyword_weight <= 1:
        raise ValueError('Keyword weight must be a finite number from zero to one.')
    names = {row['DIS_UNIQN']:row['ATT_DIS_NM'] for row in diseases}
    scores = {}
    for ids, ranks, weight in ((keyword_ids,keyword_ranks,Fraction(str(keyword_weight))),
                               (semantic_ids,None,Fraction(1))):
        if len(ids) != len(set(ids)) or any(type(i) is not int or i not in names for i in ids):
            raise ValueError('Invalid retrieval IDs.')
        if not weight:
            continue
        for position, item_id in enumerate(ids, 1):
            rank = ranks[item_id] if ranks is not None else position
            if type(rank) is not int or rank < 1:
                raise ValueError('Ranks must be positive integers.')
            scores[item_id] = scores.get(item_id, Fraction(0)) + weight / (RRF_K + rank)
    return sorted(scores, key=lambda i:(-scores[i], names[i], i))
