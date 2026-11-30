"""병증 검색의 RRF 병합. API 설계서 v1.3 7.1의 순위 규칙.

feat/ai-search/backend/ai/search.py의 fuse_rrf 계산을 기준으로,
키워드 경로의 공동 1위 처리만 설계서의 1부터 시작하는 개별 순위로 교정.
이 파일은 검색 엔진/DB API를 대신하지 않는다.
"""
from fractions import Fraction
import math

RRF_K = 60


def rank_keywords(terms, keyword_rows, diseases):
    """Score distinct affirmed expressions; equal evidence receives an equal rank."""
    valid_ids = {row['DIS_UNIQN'] for row in diseases}
    matches = {}
    for row in keyword_rows:
        term = row['term'].strip()
        if term in terms:
            if row['DIS_UNIQN'] not in valid_ids:
                raise ValueError('등록되지 않은 병증의 키워드입니다.')
            matches.setdefault(term, set()).add(row['DIS_UNIQN'])
    scores = {}
    for term in sorted(matches):
        ids = matches[term]
        weight = math.log((1 + len(valid_ids)) / (1 + len(ids))) + 1
        for item_id in ids:
            scores[item_id] = scores.get(item_id, 0.0) + weight
    ordered = sorted(scores, key=lambda item_id: (-scores[item_id], item_id))[:30]
    ranks = {}
    previous_score, rank = None, 0
    for position, item_id in enumerate(ordered, 1):
        if scores[item_id] != previous_score:
            rank, previous_score = position, scores[item_id]
        ranks[item_id] = rank
    return ordered, ranks


def fuse_rrf(keyword_ids: list[int], semantic_ids: list[int], diseases: list[dict], *, keyword_ranks=None) -> list[dict]:
    names = {row['DIS_UNIQN']: row['ATT_DIS_NM'] for row in diseases}
    scores: dict[int, Fraction] = {}
    for label, ranked_ids in (("키워드", keyword_ids), ("의미", semantic_ids)):
        seen: set[int] = set()
        for position, disease_id in enumerate(ranked_ids, start=1):
            if type(disease_id) is not int or disease_id not in names:
                raise ValueError(f'{label} 검색의 병증 식별번호 {disease_id!r}가 올바르지 않습니다.')
            if disease_id in seen:
                raise ValueError(f'{label} 검색에 병증 {disease_id}가 중복됐습니다.')
            seen.add(disease_id)
            rank = keyword_ranks[disease_id] if label == '키워드' and keyword_ranks is not None else position
            if type(rank) is not int or rank < 1:
                raise ValueError('검색 순위가 올바르지 않습니다.')
            scores[disease_id] = scores.get(disease_id, Fraction(0, 1)) + Fraction(1, RRF_K + rank)
    ordered = sorted(scores, key=lambda disease_id: (-scores[disease_id], names[disease_id], disease_id))
    return [{'id': disease_id, 'name': names[disease_id], 'score': float(scores[disease_id]), 'rank': rank}
            for rank, disease_id in enumerate(ordered, 1)]
