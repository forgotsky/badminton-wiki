import { pathToRoot } from "../util/path"
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"

const ClubNav: QuartzComponent = ({ fileData }: QuartzComponentProps) => {
  const baseDir = pathToRoot(fileData.slug!)
  const hub = `${baseDir}/hub/`
  const theme = `${baseDir}/shared/badminton-theme.css?v=34`
  const role = `${baseDir}/shared/badminton-role.js?v=34`
  const slug = fileData.slug ?? ""
  const onWikiHome = slug === "index" || slug === ""

  return (
    <>
      <link rel="stylesheet" href={theme} />
      <header class="bw-topbar">
        <a class="bw-brand" href={`${hub}#tab=archive`}>
          羽翼渐丰羽毛球俱乐部
        </a>
        <span class="bw-topbar-sub">百科</span>
      </header>
      <nav class="bw-seg-tabs" aria-label="主菜单">
        <a href={`${hub}#tab=archive`}>赛事战绩</a>
        <a href={`${hub}#tab=modes`}>玩法</a>
        <a href={`${hub}#tab=novice`} aria-current={onWikiHome ? "page" : undefined}>
          新手资料
        </a>
      </nav>
      <nav class="bw-tabbar" aria-label="底部菜单">
        <a href={`${hub}#tab=archive`}>赛事战绩</a>
        <a href={`${hub}#tab=modes`}>玩法</a>
        <a href={`${hub}#tab=novice`} aria-current={onWikiHome ? "page" : undefined}>
          新手资料
        </a>
      </nav>
      <script
        dangerouslySetInnerHTML={{
          __html: `window.BW_ASSET_BASE=${JSON.stringify(baseDir + "/")};`,
        }}
      />
      <script src={role} defer />
    </>
  )
}

ClubNav.css = `
body.bw-has-tabbar, body { }
@media (max-width: 768px) {
  body { padding-bottom: calc(76px + env(safe-area-inset-bottom)); }
}
`

export default (() => ClubNav) satisfies QuartzComponentConstructor
