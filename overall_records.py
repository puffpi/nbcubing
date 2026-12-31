"""宁波全项目排名。个人主页展示最新榜，历史纪录只按中国榜 NR 判定破纪录及并列。"""
import json
import time
from datetime import date
from http.client import HTTPException
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


API = "https://wca-api.cubing.com/person"
# 项目范围改变后不能直接跟原纪录比较，等待确认新口径。
AVERAGE_EVENTS = frozenset("333 222 444 555 666 777 333bf 333fm 333oh clock minx pyram skewb sq1 444bf 555bf".split())
EVENTS = {"single": AVERAGE_EVENTS | {"333mbf"}, "average": AVERAGE_EVENTS}
BASELINES = {
    "single": ("2018SUNK01", {
        "best": 5278, "country_rank": 67, "continent_rank": 267, "world_rank": 1531,
        "comp_name": "Vietnam Championship 2023", "comp_date": "2023-07-16",
    }),
    "average": ("2024GUOC01", {
        "best": 5402, "country_rank": 66, "continent_rank": 300, "world_rank": 1515,
        "comp_name": "2026WCA丽水魔方公开赛", "comp_date": "2026-12-06",
    }),
}


def fetch_json(url, timeout=12):
    request = Request(url, headers={"User-Agent": "NBCubing WCA data updater"})
    with urlopen(request, timeout=timeout) as response:
        return json.load(response)


def positive(value):
    return type(value) is int and value > 0


QUERY_ERRORS = (OSError, HTTPException, ValueError, KeyError, TypeError, AttributeError)


def previous_holders(kind, previous):
    holder, baseline = BASELINES[kind]
    best = baseline["country_rank"]
    holders = {holder: baseline}
    for person_id, player in previous.items():
        snapshot = player.get("overall_records", {}).get(kind)
        if not snapshot:
            continue
        nr = snapshot["country_rank"]
        if positive(nr) and nr <= best:
            if nr < best:
                best, holders = nr, {}
            holders.setdefault(person_id, snapshot)
    return best, holders


def china_ranks(kind, players, threshold, fetch):
    # 从中国榜首开始，读完可能含并列者的一整页。保留附近选手的分项名次供下次核对。
    entries = {}
    last_rank = 0
    for offset in range(0, 500, 100):
        query = {"type": kind, "scope": "country", "gender": "all",
                 "limit": 100, "offset": offset, "scopeId": "China"}
        board = fetch(f"{API}/sum-of-ranks?{urlencode(query)}")
        if (any(board[key] != query[key] for key in ("type", "scope", "gender", "scopeId"))
                or set(board["eventIds"]) != EVENTS[kind]
                or board["pagination"]["offset"] != offset or not board["results"]):
            raise ValueError("粗饼榜单范围或页码不符")
        for entry in board["results"]:
            nr = entry["rank"]
            if not positive(nr) or nr < last_rank or entry["countryId"] != "China":
                raise ValueError("粗饼榜单数据异常")
            last_rank = nr
            person_id = entry["personId"]
            if person_id in players and players[person_id]["person"]["country_iso2"] == "CN":
                ranks = entry["eventRanks"]
                if ranks.keys() != EVENTS[kind] or not all(map(positive, ranks.values())):
                    raise ValueError("粗饼各项名次不完整")
                entries[person_id] = entry
        if last_rank > threshold or not board["pagination"]["hasMore"]:
            return entries
    raise ValueError("粗饼榜单超过查询页数上限")


def personal_bests(kind, player):
    return {event: data[kind]["best"] for event, data in player.get("personal_records", {}).items()
            if event in EVENTS[kind] and kind in data}


def record_competition(kind, entry, remote, earlier, since, fetch):
    # 只有同类型的新 PR 或首次取得成绩，且对应分项排名有改善，才可能引起本次提升。
    changed = set()
    for event, value in remote.items():
        old_value = earlier["bests"].get(event)
        old_rank = earlier["event_ranks"].get(event)
        if ((not old_value or value < old_value)
                and (not old_rank or entry["eventRanks"][event] < old_rank)):
            changed.add(event)
    if not changed:
        return None

    history = fetch(f"{API}/{entry['personId']}/history?unit=competition&page=1&limit=100")
    marker = "personalSingleRecord" if kind == "single" else "personalAverageRecord"
    result = "best" if kind == "single" else "average"
    matches = {}
    for row in history["history"]:
        event = row["eventId"]
        if event not in changed or row.get(marker) != "PR" or row[result] != remote[event]:
            continue
        day = date.fromisoformat(row["date"]).isoformat()
        if day < since or (day == since and earlier.get("after_manual")):
            continue
        name = row.get("competitionNameZh") or row.get("competitionName")
        if name:
            matches[day, row.get("competitionId") or name] = (day, name)
    # 同场刷新数项仍然只有一场比赛。多场同时符合或没有真实证据时不猜测。
    return next(iter(matches.values())) if len(matches) == 1 else None


def verify_record(kind, entry, earlier, since, fetch):
    person_id = entry["personId"]
    profile = fetch(f"{API}/{person_id}")
    ranks = profile["sumOfRanks"][kind]
    if (profile["person"]["wcaId"] != person_id or profile["person"]["countryId"] != "China"
            or not positive(entry["sum"]) or ranks["country"]["sum"] != entry["sum"]
            or ranks["country"]["rank"] != entry["rank"]
            or not all(positive(ranks[scope]["rank"]) for scope in ("country", "continent", "world"))):
        raise ValueError("粗饼选手详情与榜单不一致")
    field = "bestSingle" if kind == "single" else "bestAverage"
    remote = {}
    for row in profile["events"]:
        event, score = row["eventId"], row.get(field)
        if event in EVENTS[kind] and score and positive(score.get("result")):
            if score.get("country") != entry["eventRanks"][event]:
                raise ValueError("粗饼分项名次与选手详情不一致")
            remote[event] = score["result"]
    competition = record_competition(kind, entry, remote, earlier, since, fetch)
    if not competition:
        raise ValueError("无法唯一确认产生新纪录的比赛")
    day, name = competition
    snapshot = {"best": entry["sum"], "country_rank": entry["rank"],
                "continent_rank": ranks["continent"]["rank"], "world_rank": ranks["world"]["rank"],
                "comp_name": name, "comp_date": day}
    return snapshot, remote


def previous_players(path):
    if isinstance(path, dict):
        return path
    try:
        with open(path, encoding="utf-8-sig") as source:
            return {row["person"]["wca_id"]: row for row in json.load(source)}
    except FileNotFoundError:
        return {}


def refresh_overall_records(players, previous_path, fetch=fetch_json):
    """只用 NR 比较。旧保持者追平不动，新人追平合并，严格更优才重置。"""
    current = {row["person"]["wca_id"]: row for row in players}
    previous = previous_players(previous_path)

    for person_id, player in current.items():
        player.pop("overall_records", None)
        player.pop("overall_observations", None)
        observations = previous.get(person_id, {}).get("overall_observations")
        if observations:
            player["overall_observations"] = observations.copy()
    for kind in BASELINES:
        best, holders = previous_holders(kind, previous)
        original = holders.copy()
        since = min(row["comp_date"] for row in original.values())
        try:
            entries = china_ranks(kind, current, best, fetch)
        except QUERY_ERRORS as error:
            entries = {}
            print(f"粗饼 {kind} 查询失败，沿用历史纪录：{error}")

        for person_id, entry in entries.items():
            player = current[person_id]
            observations = player.setdefault("overall_observations", {})
            earlier = observations.get(kind)
            nr = entry["rank"]
            bests = personal_bests(kind, player)
            if nr < best or (nr == best and person_id not in holders):
                # 初次接管手工纪录时，网站已有的 WCA 缓存可能比该纪录更新。
                if not earlier:
                    prior = previous.get(person_id, {})
                    initial = original.get(person_id) == BASELINES[kind][1]
                    earlier = {"bests": {} if initial else personal_bests(kind, prior),
                               "event_ranks": {}, "after_manual": initial}
                cutoff = original.get(person_id, {}).get("comp_date", since)
                try:
                    snapshot, bests = verify_record(kind, entry, earlier, cutoff, fetch)
                except QUERY_ERRORS as error:
                    # 不前移核验基准，等榜单、详情与历史均同步后再认定。
                    observations[kind] = earlier
                    print(f"暂缓 {kind} {person_id} NR {nr}：{error}")
                    continue
                if nr < best:
                    best, holders = nr, {}
                holders[person_id] = snapshot
            # WCA 导出可能仍落后于已核实的粗饼 PR，不退回较差的旧成绩。
            if earlier:
                for event, value in earlier["bests"].items():
                    bests[event] = min(bests.get(event, value), value)
            observations[kind] = {"country_rank": nr, "event_ranks": entry["eventRanks"], "bests": bests}

        for holder, record in holders.items():
            if holder in current:
                current[holder].setdefault("overall_records", {})[kind] = record.copy()
                print(f"宁波全项目 {kind}: {holder} NR {best}")
            else:
                print(f"警告：全项目 {kind} 纪录保持者 {holder} 不在本次名单中")


def daily_requests(fetch, interval=0.5, budget=240):
    """每次更新共享请求缓存。按请求开始时间限速，暂停后仍可读取已核实数据。"""
    deadline = time.monotonic() + budget
    next_start = 0
    failures = 0
    paused = False
    responses = {}

    def read(url):
        nonlocal next_start, failures, paused
        if url in responses:
            if responses[url] is None:
                raise OSError("本次更新已尝试该地址")
            return responses[url]
        if paused:
            raise OSError("本次更新已暂停粗饼请求")
        now = time.monotonic()
        if max(now, next_start) >= deadline:
            paused = True
            raise TimeoutError("粗饼更新达到时间上限")
        if next_start > now:
            time.sleep(next_start - now)
        start = time.monotonic()
        next_start = start + interval
        responses[url] = None
        try:
            if fetch is fetch_json:
                result = fetch_json(url, timeout=max(0.1, min(12, deadline - start)))
            else:
                result = fetch(url)
        except QUERY_ERRORS as error:
            failures += 1
            paused = failures >= 3 or (
                isinstance(error, HTTPError) and (error.code == 429 or error.code >= 500))
            if paused:
                print(f"暂停本轮粗饼请求：{error}")
            raise
        failures = 0
        responses[url] = result
        return result

    return read


def rank_values(data):
    """保留完整的两类 × 三区排名快照，避免新旧数据混搭。"""
    snapshot = {}
    for kind in EVENTS:
        snapshot[kind] = {}
        for scope in ("country", "continent", "world"):
            score = data[kind][scope]
            if not positive(score["rank"]) or not positive(score["sum"]):
                raise ValueError("排名或名次和无效")
            snapshot[kind][scope] = {"rank": score["rank"], "sum": score["sum"]}
    return snapshot


def refresh_player_rankings(players, previous_path, fetch=fetch_json):
    """选手当前排名独立于历史最佳。只接受对应选手的完整数据，失败沿用上次。"""
    if fetch is fetch_json:
        fetch = daily_requests(fetch)
    previous = previous_players(previous_path)
    updated = preserved = 0
    for player in players:
        person_id = player["person"]["wca_id"]
        try:
            profile = fetch(f"{API}/{person_id}")
            if profile["person"]["wcaId"] != person_id:
                raise ValueError("选手 ID 不匹配")
            snapshot = rank_values(profile["sumOfRanks"])
            updated += 1
        except QUERY_ERRORS:
            try:
                snapshot = rank_values(previous[person_id]["sum_of_ranks"])
                preserved += 1
            except QUERY_ERRORS:
                snapshot = {}
        player["sum_of_ranks"] = snapshot
    print(f"全项目当前排名：更新 {updated}，沿用 {preserved}，暂缺 {len(players)-updated-preserved}")


def refresh_all_rankings(players, previous_path, fetch=fetch_json, *, interval=0.5, budget=240):
    # 先查历史纪录，破纪录时已取得的选手详情直接复用。
    previous = previous_players(previous_path)
    read = daily_requests(fetch, interval, budget)
    refresh_overall_records(players, previous, read)
    refresh_player_rankings(players, previous, read)
