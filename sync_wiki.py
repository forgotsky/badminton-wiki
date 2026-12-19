#!/usr/bin/env python3
"""一键同步：把 vault 里的羽毛球笔记同步到 Quartz wiki 仓库并推送部署。

逻辑：
  1. 清掉 wiki 里旧的羽毛球内容（避免 vault 删了笔记、wiki 还留着）
  2. 拷 3 篇常青 + 45 篇源笔记
  3. 首页：羽毛球主页.md → index.md（加 title/aliases，Dataview 换成手动列表）
  4. git add + commit + push（无变化则跳过）
"""
from __future__ import annotations

import pathlib
import re
import shutil
import subprocess
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

VAULT = pathlib.Path("F:/Knowledge")
WIKI = pathlib.Path("F:/badminton-wiki")
CONTENT = WIKI / "content"
SUB = CONTENT / "读书笔记"


def sync() -> None:
    # 1. 清旧
    for p in list(CONTENT.glob("羽毛球*.md")) + list(CONTENT.glob("index.md")):
        p.unlink()
    SUB.mkdir(exist_ok=True)
    for p in SUB.glob("【上古教学视频】*.md"):
        p.unlink()

    # 2. 3 篇常青
    for name in ["羽毛球技术体系.md", "羽毛球七维评估.md", "羽毛球训练课实操手册.md"]:
        shutil.copy(VAULT / "朝阳" / "常青" / name, CONTENT / name)

    # 3. 首页 + 45 篇源笔记
    hp = (VAULT / "朝阳" / "常青" / "羽毛球主页.md").read_text(encoding="utf-8")
    hp = hp.replace("tags: [learning]", "tags: [learning]\naliases: [羽毛球主页, 羽翼渐丰]\ntitle: 羽翼渐丰羽毛球俱乐部", 1)
    notes = []
    for p in sorted((VAULT / "朝阳" / "3-Resources" / "读书笔记").glob("【上古教学视频】*.md")):
        shutil.copy(p, SUB / p.name)
        notes.append(p.stem)
    links = "\n".join(f"- [[{n}]]" for n in notes)
    hp = re.sub(r"```dataview.*?```", links, hp, flags=re.S)
    reports = """
## 🏸 算法、能力卡片与成长报告

- <a href="https://forgotsky.github.io/badminton-wiki/hub/">算法与报告中心</a> —— 个人能力卡片、无与伦比分队演示、南北大战分队演示与组内对抗赛的统一入口。
- <a href="https://forgotsky.github.io/badminton-wiki/player-cards/">个人能力卡片与成长报告</a> —— 81 名选手跨 12/12 与 12/19 的能力卡片、成长曲线与赛事回顾。
- <a href="https://forgotsky.github.io/badminton-wiki/planD-demo/">无与伦比分队演示</a> —— 蛇形分配后再做两两互换，把组间差距从 5.2 降到 1.56；也可粘贴新名单并自动对照历史评分。
- <a href="https://forgotsky.github.io/badminton-wiki/nanbeidazhan/">南北大战分队算法：八步逐步演示</a> —— 南北大战分队算法的交互式逐步演示，也可粘贴新名单并自动对照历史评分。
- <a href="https://forgotsky.github.io/badminton-wiki/ab-tournament/">组内对抗赛</a> —— 12/19 真实 22 对循环赛与八强淘汰赛演示，可切换随机抽签与按实力 r 均衡分组，也可上传新的双打组合。
- <a href="https://forgotsky.github.io/badminton-wiki/badminton-data/ratings.json">原始比赛记录与评分数据</a> —— 12/12 与 12/19 对阵、81 人名单、最新排名、成长历史与 team_split.py。
"""
    if "算法、能力卡片与成长报告" not in hp:
        hp = hp.replace(
            "> 羽毛球学习与教学的知识入口：从零入门到教练排课，一条龙。\n",
            "> 羽毛球学习与教学的知识入口：从零入门到教练排课，一条龙。\n" + reports,
            1,
        )
    (CONTENT / "index.md").write_text(hp, encoding="utf-8")

    print(f"✅ 内容已同步：3 篇常青 + 首页 + {len(notes)} 篇源笔记")


def push() -> None:
    subprocess.run(["git", "add", "-A"], cwd=WIKI, check=True)
    r = subprocess.run(["git", "commit", "-m", "同步：vault 羽毛球笔记更新"], cwd=WIKI)
    if r.returncode != 0:
        print("· 没有变化，跳过推送。")
        return
    subprocess.run(["git", "push", "origin", "v5"], cwd=WIKI, check=True)
    print("✅ 已推送，GitHub Actions 自动部署中（约 1 分钟生效）。")


if __name__ == "__main__":
    sync()
    push()
