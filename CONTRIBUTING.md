# 参与贡献

欢迎提交 Issue 和 Pull Request。开始前请阅读 [README](README.md)、[安全说明](SECURITY.md) 和 [架构约定](docs/ARCHITECTURE.md)。

## 本地开发

```bash
git clone https://github.com/teawalklam-ux/almighty-lite.git
cd almighty-lite
npm ci --ignore-scripts
npm test
npm run build
```

需要浏览器回归时：

```bash
npx playwright install chromium
npm run test:e2e
```

## 约定

- 界面保持中文、桌面优先。按钮必须连接真实处理，禁止假进度。
- 新工具先注册 `src/lib/tools.ts`，再实现分类组件，并补能验证真实输出的测试。
- 图像、PDF、文本等本地工具不得把用户文件上传到服务器。
- 不要提交 Cookie、密码、Token、`.env`、真实账号样本或内网地址。
- 平台页面测试只使用最小化、脱敏、不可执行的 fixture。

## 完成口径

请分别说明：本地代码、自动化测试、是否已推送、CI、部署、局域网验收、真实平台验收。这些状态不能互相替代。
