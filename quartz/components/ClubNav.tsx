import { pathToRoot } from "../util/path"
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"

const ClubNav: QuartzComponent = ({ fileData }: QuartzComponentProps) => {
  const baseDir = pathToRoot(fileData.slug!)
  const home = `${baseDir}/hub/`
  const cards = `${baseDir}/player-cards/`
  const tournament = `${baseDir}/ab-tournament/`
  const wiki = `${baseDir}/`
  const novice = `${baseDir}/#novice`
  const slug = fileData.slug ?? ""
  const onWikiHome = slug === "index" || slug === ""

  return (
    <>
      <nav class="bw-topnav" aria-label="羽翼渐丰站点导航">
        <span class="bw-brand">羽翼渐丰</span>
        <a href={home}>首页</a>
        <a href={cards}>选手能力卡片</a>
        <a href={tournament}>组内对抗赛</a>
        <a href={onWikiHome ? novice : wiki} aria-current={onWikiHome ? "page" : undefined}>
          新手与百科
        </a>
      </nav>
      <script
        dangerouslySetInnerHTML={{
          __html: `(function(){function go(){var id=decodeURIComponent((location.hash||"").slice(1));if(!id)return;var el=document.getElementById(id);if(el)el.scrollIntoView({behavior:"smooth",block:"start"});}if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",go);else go();window.addEventListener("hashchange",go);document.addEventListener("nav",function(){setTimeout(go,30);});})();`,
        }}
      />
    </>
  )
}

ClubNav.css = `
.bw-topnav {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 4px;
  padding: 8px 12px;
  background: #14532d;
  color: #fff;
  font-size: 13px;
  line-height: 1.4;
  position: sticky;
  top: 0;
  z-index: 60;
  overflow-x: auto;
}
.bw-topnav a {
  flex: 0 0 auto;
  color: #dcfce7;
  text-decoration: none;
  padding: 6px 10px;
  border-radius: 999px;
  white-space: nowrap;
}
.bw-topnav a:hover,
.bw-topnav a:focus-visible {
  background: rgba(255,255,255,.12);
  color: #fff;
  outline: none;
}
.bw-topnav a[aria-current="page"] {
  background: #fff;
  color: #14532d;
  font-weight: 700;
}
.bw-brand {
  flex: 0 0 auto;
  font-weight: 800;
  letter-spacing: .2px;
  margin-right: 6px;
  color: #fff;
  white-space: nowrap;
}
`

export default (() => ClubNav) satisfies QuartzComponentConstructor
