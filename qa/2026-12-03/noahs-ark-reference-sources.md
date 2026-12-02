# 诺亚方舟 ZZQ 画面参照记录

本轮只使用官方或授权视频页面做结构与镜头比例参照，没有下载或提交电影剧照、视频帧或其他受版权限制的图片。

| 来源 | 用途 |
| --- | --- |
| [Sony Pictures Entertainment · 2012 Trailer #1](https://www.youtube.com/watch?v=sFXGrTng0gQ) | 海上远景、发射区域和整体长度宽度观感 |
| [Sony Pictures Entertainment · 2012 Trailer #2](https://www.youtube.com/watch?v=ce0N3TEcFw0) | 侧面、斜前和入水镜头 |
| [Rotten Tomatoes · 2012 Official Clip - The Ark Launch](https://www.rottentomatoes.com/m/2012/videos/b7q123mpYWnG) | 授权方舟发射片段 |
| [Rotten Tomatoes · 2012 Official Clip - The Arks](https://www.rottentomatoes.com/m/2012/videos/nj1R0itm2vCs) | 授权多方舟镜头 |
| [Movieclips · 2012 The Ark Launch Scene](https://www.youtube.com/watch?v=B-Wf5QOHPxw) | 发射过程的补充角度 |
| [Movieclips · 2012 The Arks Scene](https://www.youtube.com/watch?v=qgRXFJqB-9Q) | 方舟群和侧面结构补充角度 |

可观察到的共同结构是深灰/蓝灰封闭船体、宽大圆滑楔形艏、低矮连续分层上层、长条水平窗带、少量顶部设备和封闭高艉。片段支持比例与结构观感复原，没有提供官方工程尺寸。当前 `length`、`beamWater`、`draft` 是基于镜头的游戏比例估计，不代表电影设定的工程数据。

稳定轴保持 `FLEET → createNavalVessel → createHullLoft/ShipPhysics/Camera/HUD`。变化轴只在 `NOAHS_ARK` 的规格、house rings 和 `noahsArkDetails`。不变量是舰船 ID 唯一、`completeVessel` 派生甲板/环面为单一来源、物理与可视船壳共享同一 loft、局部坐标保持 `+X` 艏与 `+Z` 右舷。
