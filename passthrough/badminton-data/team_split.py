#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
南北大战 · 羽毛球双打分队程序（标准库实现，Python 3.8+）

用法
----
    python3 team_split.py                                   # 用同目录 sample_roster.csv + history_r.csv，输出到 output/
    python3 team_split.py --roster 名单.csv --history history_r.csv --threshold 2.0 --output-dir output

输入 CSV 格式（UTF-8 / UTF-8-BOM 均可，列名也接受中文别名）
----------------------------------------------------------
本次名单 roster.csv：
    name            选手姓名（必填，不能重复）
    gender          性别：男 / 女（也接受 M/F、male/female）
    fixed_partner   固定搭档的姓名；没有固定搭档就留空。两人必须互相填写对方（也可只填一边，程序会自动补全并提示）。
    pair_id         （可选的替代写法）同一编号的两人为一对固定搭档，例如 P1/P1。与 fixed_partner 二选一即可。
    gender 若留空，会用历史 r 值库里的性别。
历史 r 值库 history.csv：
    name, r         必填；rank、gender 可选。
    名单里查不到历史记录的选手视为新人，r = 0.0。

八步流程
--------
1 锁定固定搭档：整包成一个单元，单元 r = 两人 r 之和，性别不限，不拆不换。
2 中位数分桶：全体参赛者 r 的中位数 m 为分界线；个人 r > m 为高，否则为低。
  固定队按单元平均 r（= 单元 r / 2）与 m 比较：> m 进高桶，否则进低桶。
  每桶目标队数 = 总单元数 / 2（总数为奇数时高桶多 1）；减去桶内固定队数 = 该桶还缺的自由队数。
3 自由配对：自由球员按 r 从高到低排，前 2×高桶空位数 人进高分组，其余进低分组。
  组内：男生按 r 从高到低依次挑 r 最接近的未配对女生（并列时取 r 较高者）；
  剩下的同性球员按 r 从高到低相邻两两配对（暂时允许男男 / 女女）。
4 性别微调：只处理自由女女队（固定队不拆）。女女队中的一名女生与某个自由男男队中的一名男生互换，
  变成两支男女队；优先同一桶内互换，其次选让两队 r 变化最小的组合（|女生 r − 男生 r| 最小）。循环到没有女女队。
5 蛇形分 A/B：全部单元按单元总 r 从高到低排序，按 1→A、2→B、3→B、4→A、5→A、6→B … 的蛇形放置。
6 跨组整队互换：每次枚举 A 组一队 ↔ B 组一队 的全部互换，选让 |A总r − B总r| 下降最多的一组执行；
  互换不拆队，女女队数不变（每次仍复查）。若贪心卡住但仍未收敛，则搜索最少次数的互换组合。
7 收敛：没有女女队 且 |A总r − B总r| < 阈值（默认 2）。
8 场地：按单元平均 r 的正负：平均 r > 0 → 高手场，平均 r ≤ 0 → 新手场；同时列出每名选手个人 r 的场地。
"""
import argparse
import csv
import itertools
import json
import os
import statistics
import sys
from collections import Counter

EPS = 1e-9


class InputError(Exception):
    pass


# ---------------------------------------------------------------- 读入
def _pick(row, *keys):
    for k in keys:
        for rk in row:
            if rk is not None and rk.strip().lower() == k.lower():
                v = row[rk]
                return (v or "").strip()
    return None


def norm_gender(g):
    if g is None:
        return None
    s = g.strip().lower()
    if s in ("男", "m", "male", "man", "♂"):
        return "男"
    if s in ("女", "f", "female", "woman", "w", "♀", "★女", "★"):
        return "女"
    if s == "":
        return None
    raise InputError("无法识别的性别：%r（请填 男 / 女）" % g)


def read_history(path):
    hist = {}
    with open(path, newline="", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            name = _pick(row, "name", "选手", "姓名", "player")
            if not name:
                continue
            rv = _pick(row, "r", "实力值r(x100)", "实力值", "实力值r", "rating")
            try:
                r = float(rv)
            except (TypeError, ValueError):
                raise InputError("历史 r 值库中 %s 的 r 不是数字：%r" % (name, rv))
            rank = _pick(row, "rank", "名次")
            try:
                rank = int(float(rank)) if rank else None
            except ValueError:
                rank = None
            hist[name] = {"r": r, "rank": rank, "gender": norm_gender(_pick(row, "gender", "性别"))}
    if not hist:
        raise InputError("历史 r 值库为空：%s" % path)
    # 没有名次列时按 r 排序补名次
    if any(v["rank"] is None for v in hist.values()):
        order = sorted(hist, key=lambda n: -hist[n]["r"])
        for i, n in enumerate(order, 1):
            if hist[n]["rank"] is None:
                hist[n]["rank"] = i
    return hist


def read_roster(path, hist):
    players, notes = [], []
    with open(path, newline="", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    raw = []
    for row in rows:
        name = _pick(row, "name", "姓名", "选手", "player")
        if not name:
            continue
        raw.append({
            "name": name,
            "gender": norm_gender(_pick(row, "gender", "性别")),
            "partner": _pick(row, "fixed_partner", "固定搭档", "partner", "搭档") or "",
            "pair_id": _pick(row, "pair_id", "固定搭档编号", "搭档编号", "pair") or "",
        })
    names = [p["name"] for p in raw]
    dup = [n for n, c in Counter(names).items() if c > 1]
    if dup:
        raise InputError("名单中姓名重复：%s" % "、".join(dup))
    byname = {p["name"]: p for p in raw}

    # pair_id 写法 → 转成 fixed_partner
    pid = {}
    for p in raw:
        if p["pair_id"]:
            pid.setdefault(p["pair_id"], []).append(p["name"])
    for k, members in pid.items():
        if len(members) != 2:
            raise InputError("pair_id=%s 有 %d 人（%s），固定搭档必须恰好两人" % (k, len(members), "、".join(members)))
        a, b = members
        for x, y in ((a, b), (b, a)):
            if byname[x]["partner"] and byname[x]["partner"] != y:
                raise InputError("%s 的 fixed_partner 与 pair_id 不一致" % x)
            byname[x]["partner"] = y

    for p in raw:
        q = p["partner"]
        if not q:
            continue
        if q == p["name"]:
            raise InputError("%s 的固定搭档写成了自己" % p["name"])
        if q not in byname:
            raise InputError("%s 的固定搭档 %s 不在本次名单中" % (p["name"], q))
        back = byname[q]["partner"]
        if back and back != p["name"]:
            raise InputError("固定搭档不互相匹配：%s → %s，但 %s → %s" % (p["name"], q, q, back))
        if not back:
            byname[q]["partner"] = p["name"]
            notes.append("%s 未填写固定搭档，已按 %s 的填写自动补为 %s" % (q, p["name"], p["name"]))

    for p in raw:
        h = hist.get(p["name"])
        g = p["gender"] or (h["gender"] if h else None)
        if g is None:
            raise InputError("%s 没有性别，且历史库中也查不到" % p["name"])
        if p["gender"] and h and h["gender"] and p["gender"] != h["gender"]:
            notes.append("%s 名单性别(%s)与历史库(%s)不同，按名单为准" % (p["name"], p["gender"], h["gender"]))
        players.append({
            "name": p["name"], "gender": g,
            "r": h["r"] if h else 0.0,
            "rank": h["rank"] if h else None,
            "new": h is None,
            "partner": p["partner"],
        })
    if len(players) < 4:
        raise InputError("参赛人数太少（至少 4 人）")
    if len(players) % 2:
        raise InputError("参赛人数为奇数（%d 人），双打无法全部两两成队" % len(players))
    return players, notes


# ---------------------------------------------------------------- 单元
_uid = [0]


def make_unit(members, fixed, bucket=None):
    _uid[0] += 1
    members = sorted(members, key=lambda p: -p["r"])
    genders = "".join(p["gender"] for p in members)
    kind = "男女" if ("男" in genders and "女" in genders) else ("男男" if genders == "男男" else "女女")
    return {"id": _uid[0], "members": members, "fixed": fixed, "bucket": bucket,
            "r": round(sum(p["r"] for p in members), 6), "kind": kind}


def refresh(u):
    u["members"] = sorted(u["members"], key=lambda p: -p["r"])
    genders = "".join(p["gender"] for p in u["members"])
    u["kind"] = "男女" if ("男" in genders and "女" in genders) else ("男男" if genders == "男男" else "女女")
    u["r"] = round(sum(p["r"] for p in u["members"]), 6)
    return u


def is_ff(u):
    return u["kind"] == "女女"


def ff_count(units):
    return sum(1 for u in units if is_ff(u))


def p_json(p):
    return {"name": p["name"], "gender": p["gender"], "r": p["r"], "rank": p["rank"], "new": p["new"],
            "court": "高手场" if p["r"] > 0 else "新手场"}


def u_json(u, label=None):
    d = {"id": u["id"], "label": label or u.get("label"), "fixed": u["fixed"], "bucket": u["bucket"],
         "kind": u["kind"], "r": round(u["r"], 2), "avg": round(u["r"] / 2, 2),
         "women": sum(1 for p in u["members"] if p["gender"] == "女"),
         "court": "高手场" if u["r"] / 2 > 0 else "新手场",
         "members": [p_json(p) for p in u["members"]]}
    return d


def label_units(units):
    """按单元总 r 从高到低编号 U1, U2, …"""
    for i, u in enumerate(sorted(units, key=lambda u: (-u["r"], u["id"])), 1):
        u["label"] = "U%d" % i


# ---------------------------------------------------------------- 算法
def run(players, threshold=2.0, snake="snake"):
    _uid[0] = 0
    trace = {}
    byname = {p["name"]: p for p in players}
    n_players = len(players)

    # 第 1 步：锁定固定搭档
    fixed_units, free_players, seen = [], [], set()
    for p in players:
        if p["name"] in seen:
            continue
        if p["partner"]:
            q = byname[p["partner"]]
            seen.update([p["name"], q["name"]])
            fixed_units.append(make_unit([p, q], True))
        else:
            seen.add(p["name"])
            free_players.append(p)
    if len(free_players) % 2:
        raise InputError("自由球员人数为奇数（%d 人），无法全部两两成队" % len(free_players))
    total_units = len(fixed_units) + len(free_players) // 2
    for i, u in enumerate(sorted(fixed_units, key=lambda u: (-u["r"], u["id"])), 1):
        u["label"] = "F%d" % i
    trace["step1"] = {"fixed": [u_json(u) for u in sorted(fixed_units, key=lambda u: -u["r"])],
                      "free": [p_json(p) for p in sorted(free_players, key=lambda p: -p["r"])],
                      "total_units": total_units}

    # 第 2 步：中位数分桶
    rs = sorted(p["r"] for p in players)
    median = statistics.median(rs)
    for u in fixed_units:
        u["bucket"] = "高" if u["r"] / 2 > median + EPS else "低"
    fh = sum(1 for u in fixed_units if u["bucket"] == "高")
    fl = len(fixed_units) - fh
    target_high = (total_units + 1) // 2
    target_low = total_units - target_high
    need_high = target_high - fh
    need_low = target_low - fl
    overflow_note = None
    if need_high < 0 or need_low < 0:
        # 某桶固定队已超过目标：固定队不动，空位不为负，另一桶拿走全部自由队
        overflow_note = "有一个桶的固定队数已超过目标队数，该桶不再放入自由队，其余自由队全部进入另一个桶。"
        need_high = max(0, need_high)
        need_low = len(free_players) // 2 - need_high
        if need_low < 0:
            need_low, need_high = 0, len(free_players) // 2
    trace["step2"] = {
        "median": round(median, 3), "n": n_players,
        "high_players": [p_json(p) for p in sorted(players, key=lambda p: -p["r"]) if p["r"] > median + EPS],
        "low_players": [p_json(p) for p in sorted(players, key=lambda p: -p["r"]) if not p["r"] > median + EPS],
        "fixed_high": [u_json(u) for u in fixed_units if u["bucket"] == "高"],
        "fixed_low": [u_json(u) for u in fixed_units if u["bucket"] == "低"],
        "total_units": total_units, "target_high": target_high, "target_low": target_low,
        "need_high": need_high, "need_low": need_low, "note": overflow_note,
    }

    # 第 3 步：自由球员分配到桶并配对
    free_sorted = sorted(free_players, key=lambda p: (-p["r"], p["name"]))
    groups = {"高": free_sorted[:2 * need_high], "低": free_sorted[2 * need_high:]}
    free_units, pairing_log = [], {}
    for b in ("高", "低"):
        g = groups[b]
        men = [p for p in g if p["gender"] == "男"]
        women = [p for p in g if p["gender"] == "女"]
        log = []
        unpaired_w = list(women)
        left_m = []
        for m in men:  # 已按 r 从高到低
            if not unpaired_w:
                left_m.append(m)
                continue
            w = min(unpaired_w, key=lambda w: (round(abs(w["r"] - m["r"]), 6), -w["r"]))
            unpaired_w.remove(w)
            u = make_unit([m, w], False, b)
            free_units.append(u)
            log.append({"type": "男女", "a": p_json(m), "b": p_json(w), "diff": round(abs(m["r"] - w["r"]), 2), "unit": u["id"]})
        for rest, kind in ((left_m, "男男"), (unpaired_w, "女女")):
            rest = sorted(rest, key=lambda p: -p["r"])
            for i in range(0, len(rest) - 1, 2):
                u = make_unit([rest[i], rest[i + 1]], False, b)
                free_units.append(u)
                log.append({"type": kind, "a": p_json(rest[i]), "b": p_json(rest[i + 1]),
                            "diff": round(abs(rest[i]["r"] - rest[i + 1]["r"]), 2), "unit": u["id"]})
        pairing_log[b] = log
    for i, u in enumerate(sorted(free_units, key=lambda u: (-u["r"], u["id"])), 1):
        u["label"] = "P%d" % i
    step3_units = [dict(u_json(u)) for u in free_units]
    step3_by_id = {u["id"]: u["label"] for u in free_units}
    trace["step3"] = {"high_group": [p_json(p) for p in groups["高"]], "low_group": [p_json(p) for p in groups["低"]],
                      "log": pairing_log, "units": step3_units, "ff": ff_count(free_units)}

    # 第 4 步：性别微调
    swaps4 = []
    guard = 0
    while ff_count(free_units) > 0:
        guard += 1
        if guard > 100:
            break
        ff_units = [u for u in free_units if u["kind"] == "女女"]
        mm_units = [u for u in free_units if u["kind"] == "男男" and not u["fixed"]]
        if not mm_units:
            break
        best = None
        for fu in ff_units:
            for mu in mm_units:
                for w in fu["members"]:
                    for m in mu["members"]:
                        key = (0 if fu["bucket"] == mu["bucket"] else 1, round(abs(w["r"] - m["r"]), 6),
                               fu["id"], mu["id"])
                        if best is None or key < best[0]:
                            best = (key, fu, mu, w, m)
        _, fu, mu, w, m = best
        before = [u_json(fu), u_json(mu)]
        fu["members"] = [x for x in fu["members"] if x is not w] + [m]
        mu["members"] = [x for x in mu["members"] if x is not m] + [w]
        refresh(fu)
        refresh(mu)
        # 互换后单元所在桶：按单元平均 r 与中位数重新判断（仅用于展示）
        for u in (fu, mu):
            u["bucket"] = "高" if u["r"] / 2 > median + EPS else "低"
        swaps4.append({"woman": p_json(w), "man": p_json(m), "before": before,
                       "after": [u_json(fu), u_json(mu)], "ff_after": ff_count(free_units + fixed_units)})
    all_units = fixed_units + free_units
    pre4 = {u["id"]: u["label"] for u in free_units}
    label_units(all_units)
    unresolved_ff = ff_count(all_units)
    for d in step3_units:
        d["label"] = step3_by_id[d["id"]]
    trace["step3"]["units"] = step3_units
    for sw in swaps4:
        for d in sw["before"]:
            d["label"] = pre4.get(d["id"], d["label"])
    trace["step4"] = {"swaps": swaps4, "units": [u_json(u) for u in sorted(all_units, key=lambda u: -u["r"])],
                      "ff": unresolved_ff,
                      "fixed_ff": sum(1 for u in fixed_units if is_ff(u))}

    # 第 5 步：蛇形分 A/B
    order = sorted(all_units, key=lambda u: (-u["r"], u["id"]))
    A, B = [], []
    placement = []
    for i, u in enumerate(order):
        if snake == "alternate":
            g = "A" if i % 2 == 0 else "B"
        else:  # 蛇形：A B | B A | A B | B A …
            g = "A" if (i % 4 in (0, 3)) else "B"
        (A if g == "A" else B).append(u)
        placement.append({"pos": i + 1, "group": g, "unit": u_json(u)})

    def totals(A, B):
        sa = round(sum(u["r"] for u in A), 6)
        sb = round(sum(u["r"] for u in B), 6)
        return sa, sb, round(abs(sa - sb), 6)

    def snap(A, B, k, swap=None):
        sa, sb, d = totals(A, B)
        return {"k": k, "A": round(sa, 2), "B": round(sb, 2), "diff": round(d, 2),
                "ff": ff_count(A + B), "swap": swap,
                "unitsA": [u["id"] for u in A], "unitsB": [u["id"] for u in B]}

    conv = [snap(A, B, 0)]
    trace["step5"] = {"order": placement, "snake": snake, "state": conv[0]}

    # 第 6 步：跨组整队互换
    swap_log = []

    def converged(A, B):
        return ff_count(A + B) == 0 and totals(A, B)[2] < threshold - EPS

    def candidates(A, B):
        cur = totals(A, B)[2]
        out = []
        for a in A:
            for b in B:
                nd = abs((totals(A, B)[0] - a["r"] + b["r"]) - (totals(A, B)[1] - b["r"] + a["r"]))
                # 互换后女女队数 = 当前女女队数（整队互换不改变任何单元）
                out.append((round(nd, 6), a, b))
        out.sort(key=lambda x: (x[0], x[1]["id"], x[2]["id"]))
        return cur, out

    greedy_stuck = False
    guard = 0
    while not converged(A, B) and guard < 200:
        guard += 1
        cur, cands = candidates(A, B)
        improving = [c for c in cands if c[0] < cur - EPS]
        if ff_count(A + B) > 0:
            break  # 女女队只能靠拆队解决，整队互换无效
        if not improving:
            greedy_stuck = True
            break
        nd, a, b = improving[0]
        A = [b if u is a else u for u in A]
        B = [a if u is b else u for u in B]
        rec = {"a": u_json(a), "b": u_json(b), "from": "A", "method": "贪心"}
        swap_log.append(rec)
        conv.append(snap(A, B, len(swap_log), rec))

    if greedy_stuck and not converged(A, B):
        # 贪心卡住：搜索最少次数的整队互换。k 次互换至多让 A 组的 k 队与 B 组的 k 队交换，
        # 因此枚举 A 中 k 队、B 中 k 队的组合，找到后拆成 k 次一对一整队互换。
        found = None
        for k in range(2, min(len(A), len(B)) + 1):
            best = None
            for xa in itertools.combinations(A, k):
                for xb in itertools.combinations(B, k):
                    nd = abs(sa - sum(u["r"] for u in xa) + sum(u["r"] for u in xb)
                             - (sb - sum(u["r"] for u in xb) + sum(u["r"] for u in xa)))
                    if nd < threshold - EPS and (best is None or nd < best[0]):
                        best = (nd, xa, xb)
            if best:
                found = best
                break
            if k >= 4:
                break
        if found:
            _, xa, xb = found
            for a, b in zip(sorted(xa, key=lambda u: -u["r"]), sorted(xb, key=lambda u: u["r"])):
                A = [b if u is a else u for u in A]
                B = [a if u is b else u for u in B]
                rec = {"a": u_json(a), "b": u_json(b), "from": "A", "method": "最少互换搜索"}
                swap_log.append(rec)
                conv.append(snap(A, B, len(swap_log), rec))

    # 第 7 步
    sa, sb, diff = totals(A, B)
    ok = converged(A, B)
    # 第 8 步：场地
    A = sorted(A, key=lambda u: -u["r"])
    B = sorted(B, key=lambda u: -u["r"])

    def court_split(units):
        hi = [u for u in units if u["r"] / 2 > 0]
        lo = [u for u in units if u["r"] / 2 <= 0]
        return hi, lo

    courts = {}
    for gname, G in (("A", A), ("B", B)):
        hi, lo = court_split(G)
        courts[gname] = {"高手场": [u_json(u) for u in hi], "新手场": [u_json(u) for u in lo]}
    indiv = {"高手场": [], "新手场": []}
    for p in sorted(players, key=lambda p: -p["r"]):
        indiv["高手场" if p["r"] > 0 else "新手场"].append(p_json(p))

    units_json = {u["id"]: u_json(u) for u in all_units}
    result = {
        "threshold": threshold,
        "players": [p_json(p) for p in sorted(players, key=lambda p: -p["r"])],
        "n_players": n_players, "n_units": total_units,
        "n_fixed": len(fixed_units), "n_new": sum(1 for p in players if p["new"]),
        "n_women": sum(1 for p in players if p["gender"] == "女"),
        "median": round(median, 3),
        "trace": trace,
        "convergence": conv,
        "swaps": swap_log,
        "converged": ok,
        "final": {
            "A": [u_json(u) for u in A], "B": [u_json(u) for u in B],
            "sumA": round(sa, 2), "sumB": round(sb, 2), "diff": round(diff, 2),
            "ff": ff_count(A + B),
            "ff_units": [u_json(u) for u in A + B if is_ff(u)],
        },
        "courts": courts, "individual_courts": indiv,
        "units": units_json,
    }
    return result


# ---------------------------------------------------------------- 文本输出
def fmt_p(p):
    s = "%s%s" % (p["name"], "♀" if p["gender"] == "女" else "")
    if p["new"]:
        s += "(新)"
    return "%s %s" % ("#%d" % p["rank"] if p["rank"] else "#-", s)


def fmt_u(u):
    tag = "固定" if u["fixed"] else u["kind"]
    return "%s[%s] %s ｜ 单元r %+.1f ｜ 平均 %+.2f ｜ %s" % (
        u["label"], tag, " + ".join(fmt_p(p) for p in u["members"]), u["r"], u["avg"], u["court"])


def text_report(res):
    L = []
    f = res["final"]
    L.append("南北大战 · 分队结果")
    L.append("参赛 %d 人（女生 %d，新人 %d），共 %d 个单元，其中固定搭档 %d 对；中位数 m = %s；收敛阈值 %s" % (
        res["n_players"], res["n_women"], res["n_new"], res["n_units"], res["n_fixed"], res["median"], res["threshold"]))
    L.append("")
    for g in ("A", "B"):
        us = f[g]
        L.append("%s 组：%d 队，总 r = %+.1f" % (g, len(us), f["sum" + g]))
        for u in us:
            L.append("   " + fmt_u(u))
    L.append("")
    L.append("A、B 总 r 差 |Δr| = %.1f（阈值 < %s）；女女队 %d 支 → %s" % (
        f["diff"], res["threshold"], f["ff"], "已收敛" if res["converged"] else "未收敛"))
    L.append("跨组互换 %d 次" % len(res["swaps"]))
    for i, s in enumerate(res["swaps"], 1):
        c = res["convergence"][i]
        L.append("   互换%d：A 组 %s ↔ B 组 %s  →  |Δr| = %.1f" % (i, s["a"]["label"], s["b"]["label"], c["diff"]))
    L.append("")
    L.append("场地分配（按单元平均 r：> 0 高手场，≤ 0 新手场）")
    for g in ("A", "B"):
        for c in ("高手场", "新手场"):
            us = res["courts"][g][c]
            L.append("   %s 组 · %s：%s" % (g, c, "；".join("%s(%s)" % (u["label"], " + ".join(p["name"] for p in u["members"])) for u in us) or "无"))
    return "\n".join(L)


# ---------------------------------------------------------------- 主程序
def main(argv=None):
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser(description="南北大战 羽毛球双打分队", formatter_class=argparse.RawDescriptionHelpFormatter,
                                 epilog=__doc__)
    ap.add_argument("--roster", default=os.path.join(here, "sample_roster.csv"), help="本次参赛名单 CSV")
    ap.add_argument("--history", default=os.path.join(here, "history_r.csv"), help="历史 r 值库 CSV")
    ap.add_argument("--threshold", type=float, default=2.0, help="收敛阈值（默认 2.0）")
    ap.add_argument("--output-dir", default=os.path.join(here, "output"), help="输出目录")
    ap.add_argument("--snake", choices=["snake", "alternate"], default="snake",
                    help="第 5 步放置方式：snake=蛇形 1A 2B 3B 4A（默认）；alternate=严格交替 1A 2B 3A 4B")
    ap.add_argument("--title", default="南北大战", help="报表标题")
    args = ap.parse_args(argv)
    try:
        hist = read_history(args.history)
        players, notes = read_roster(args.roster, hist)
        res = run(players, args.threshold, args.snake)
    except (InputError, FileNotFoundError) as e:
        print("输入有误：%s" % e, file=sys.stderr)
        return 2
    res["notes"] = notes
    res["inputs"] = {"roster": os.path.basename(args.roster), "history": os.path.basename(args.history)}
    res["title"] = args.title
    os.makedirs(args.output_dir, exist_ok=True)
    txt = text_report(res)
    with open(os.path.join(args.output_dir, "result.json"), "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
    with open(os.path.join(args.output_dir, "result.txt"), "w", encoding="utf-8") as f:
        f.write(txt + "\n")
    with open(os.path.join(args.output_dir, "final_teams.csv"), "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["组别", "单元", "类型", "成员1", "成员1性别", "成员1_r", "成员2", "成员2性别", "成员2_r", "单元总r", "平均r", "女生数", "场地"])
        for g in ("A", "B"):
            for u in res["final"][g]:
                m1, m2 = u["members"]
                w.writerow([g + "组", u["label"], "固定" if u["fixed"] else u["kind"], m1["name"], m1["gender"], m1["r"],
                            m2["name"], m2["gender"], m2["r"], u["r"], u["avg"], u["women"], u["court"]])
    from html_report import render_html
    with open(os.path.join(args.output_dir, "report.html"), "w", encoding="utf-8") as f:
        f.write(render_html(res))
    for n in notes:
        print("提示：" + n)
    print(txt)
    print("\n输出目录：%s（report.html、result.json、result.txt、final_teams.csv）" % args.output_dir)
    return 0 if res["converged"] else 1


if __name__ == "__main__":
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    sys.exit(main())
