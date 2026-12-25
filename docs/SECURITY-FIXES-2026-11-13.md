# 2026-11-13 依赖安全修复

## 修改

- Vite 从 6.4.4 升级到 6.4.5，修复开发服务器文件访问限制绕过（GHSA-8g5g-mxqh-grgj）。
- 保留 Archiver 8.0.0 及现有 ZIP API，使用有范围的 npm override，将其 readdir-glob 子依赖固定为上游已修复的 4.0.0。该版本依赖 minimatch 11，锁文件实际解析为 11.0.8，修复 GHSA-g3hv-75wg-m249。
- override 只作用于 Archiver 的该子依赖，未忽略审计条目，也未强制降级 Archiver。待 Archiver 自身声明兼容的依赖范围后，可评估移除 override。
- readdir-glob 4 需要 Node 20 以上；本项目既有开发要求、CI 和 NAS 镜像使用 Node 22 以上，满足要求。
- CI 的 npm 审计门槛从 high 提高到 moderate。

## 回归覆盖

新增真实 ZIP 输出测试，覆盖嵌套中文目录、字面方括号文件名、隐藏文件、空子目录和空归档；保留原有媒体包、批量归档、ZIP 内容及交付测试。

更新后的完整 npm audit 结果为 0 个漏洞。本地完整单元测试 93/93、浏览器回归 13/13、TypeScript 检查和生产构建全部通过。远端 CI 和 NAS 验收在发布记录中单独记录，不以依赖审计替代功能测试。

## 上游依据

- [Vite 漏洞与修复版本](https://github.com/advisories/GHSA-8g5g-mxqh-grgj)
- [minimatch 漏洞与修复版本](https://github.com/advisories/GHSA-g3hv-75wg-m249)
- [readdir-glob 4.0.0 上游发布说明](https://github.com/Yqnn/node-readdir-glob/releases/tag/v4.0.0)
