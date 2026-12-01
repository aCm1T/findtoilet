# 寻厕

面向中文旅行者的欧洲厕所地图。查看附近设施的价格、开放时间、楼层、进入条件和历史门禁报告，也可以把自己的观察记在设备上。

**[打开寻厕](https://acm1t.github.io/findtoilet/web/)** · [独立离线版](https://acm1t.github.io/findtoilet/web/downloads/xunce-offline.html) · [提交点位勘误](https://github.com/aCm1T/findtoilet/issues/new/choose)

## 手机上使用

打开地图后，可在「切换城市」中搜索中外文城市名，在当前城市搜索门店、地址或门禁。点击「附近」允许定位后，应用选择最近的收录城市，在列表中显示直线距离。步行路线可从详情跳转至 Google 地图或苹果地图。

- iPhone 在 Safari 点分享并选择「添加到主屏幕」。Android 可通过浏览器菜单或设置中的安装按钮添加。
- 出发前打开「设置与离线」，保存目的地或全部城市。断网后仍可搜索已保存的点、看详情和做记录。巴黎、尼斯、里昂、马赛、凡尔赛、佛罗伦萨和罗马部分中心区域内置轻量街图，包括梵蒂冈一带；其他区域可继续查点位，完整街图及外部导航需联网。
- 地点详情中的「记一条」保存日期、密码、费用、条件和备注。地图可按中心位置添加私人点位。我的记录可以导出为 JSON 并在另一设备导入。同一地点已有的本机记录在导入时优先保留。清除浏览器数据前请导出备份。
- 详情中的「提交公开勘误」在 GitHub 新建草稿，由提交者自行检查并公开。维护者核对分店与来源后更新地图。个人笔记不随链接传送。

## 覆盖与证据

2026-12-01 的数据目录有 **13 国、36 城、10,231 条设施记录**。瑞士收录蒙特勒 13 处、洛桑 18 处、菲斯普 4 处、采尔马特 15 处。设施数包含已关闭、受限和位置待核的点。地图默认隐藏已标为关闭、私人、禁止进入以及位置无法核实的记录。

采尔马特有 12 处可直接导航。富里山站、特罗肯施泰格山站和奥伯马滕体育中心已确认有厕所，目前只能定位到场馆。打开「含位置待核」可查看这 3 处的站内或场馆指引。

法国市政资料与游客的门店报告按来源展示。成功使用、失败、条件变更及地点冲突分别保留日期和原文链接。有些较早的上游社区记录没有逐条原帖或日期，详情会提示。检索日期和现场成功使用日期各有含义。开放时间、个人经历和价格都可能变化。

## 本地运行与构建

从仓库根目录启动，访问 [本机预览](http://127.0.0.1:8765/web/)。

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

不需要安装前端依赖。Leaflet 和聚合插件随站点提供。首次安装 PWA 需要 HTTPS 或 localhost。

```sh
# 校验并合并基础点位、社区记录和有来源的修订
python3 scripts/build-catalog.py

# 在更改数据、前端、依赖或图标后重新生成 PWA 壳清单和可下载的单文件版
python3 scripts/package-site.py

# 可选，生成可直接用浏览器打开的独立离线文件
python3 scripts/package-site.py --offline /tmp/xunce-offline.html
```

- `data/toilets/` 存基础城市 GeoJSON，`data/community/` 存继承的社区记录。
- `data/review/` 保存逐城市修订。门禁报告包含 `kind`、`date`、`note`、`url` 及可选的字符串 `code`。保持前导零；地标无法唯一确定的记录可设 `location_unverified: true`。当天实测与历史码分开保留。
- `python3 scripts/france-data/build.py` 可从同目录的归档市政快照和门店资料复建法国修订，然后运行通用构建。若替换市政原表，同步更新采集日、字段映射并核对状态。
- 新增城市先在 `data/cities.json` 定义中心和城市键，并提供对应基础 GeoJSON。客户端读取索引中的 `data` 路径；修改后的城市分片位于 `data/catalog/`。
- GitHub Pages 以 `main` 根目录发布。根路径、`web/` 和旧版 `web/map.html?city=…&toilet=…` 都可进入地图。城市数据联网时优先请求新版本，离线回退设备缓存。公开站的个人记录和单文件的记录分开保存，可用 JSON 备份迁移。

## 来源和许可

本项目基于 [Jaime-Gu/findtoilet](https://github.com/Jaime-Gu/findtoilet)，代码沿用 [MIT 许可](LICENSE)。地图点位来自 [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)（ODbL）及 [Toilet Map UK](https://www.toiletmap.org.uk/dataset)（CC BY 4.0）。[巴黎开放数据](https://opendata.paris.fr/explore/dataset/sanisettesparis/)和[尼斯都会区公厕数据](https://cartes.nicecotedazur.org/heberge2/rest/services/Equipements/Toilettes_publiques/MapServer/0)补充设施状态与价格。离线简图包括巴黎市道路、IGN 水系和 OpenStreetMap 数据，使用时在地图显示归属。Leaflet 及 Leaflet.markercluster 的许可附在 `web/assets/vendor/`。运营商、城市旅游局和游客原帖的链接保留在点位详情中。
