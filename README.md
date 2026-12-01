# WE Learn 答案助手

WE Learn 课件答案只读提取工具。项目同时提供 **Microsoft Edge / Chrome Manifest V3 扩展**和 **Tampermonkey 用户脚本**，可读取页面中已经加载的正确答案并在悬浮面板中展示。

> 工具不会自动填空、点击平台提交按钮或调用提交接口。请仅用于个人学习、答案核对和错题复盘，并遵守学校及课程平台的使用规定。

## 1.2.1 更新

- 同一页混用原生课件题和通用答案标记时，两种解析规则均可生效；已识别的原生答案不会被通用规则重复列出。
- 旧版同组多空逐空读取；明确的答案 `0`、`1`、`True`、`False` 不再被当成状态标记丢掉。
- 听说教程按练习组匹配选择题题干，并支持正确标记在选项内部的样式。
- 仅修改答案属性或答案文本的动态页面也会自动重扫；不会把可编辑输入框的当前值当作标准答案。

## 1.2.0 更新

- 新增新版“听说教程”Angular 课件支持：
  - `et-blank` 填空题读取 `.key` 标准答案。
  - `et-choice` 选择题读取正确选项上的 `.key` 标记。
  - 自动生成空位所在的句子、表格行或对应问题作为题干。
- 保留旧版视听说 / 综合教程的 `data-solution`、原生选项和网络响应兼容逻辑。
- 切换 Word Bank / Exercise Tab 后，通过 `MutationObserver` 自动重扫。
- 重新设计悬浮面板：筛选、来源标签、折叠、隐藏与快捷恢复、单条复制和一键复制。
- 扩展使用 `world: "MAIN"`，可以读取页面自身的运行时结构和网络响应。

## 安装扩展

1. 在 Edge 地址栏打开 `edge://extensions`。
2. 开启“开发人员模式”。
3. 点击“加载解压缩的扩展”，选择本仓库的 `extension` 目录。
4. 打开或刷新 WE Learn 页面。

扩展匹配 `*://*.sflep.com/*` 并注入所有 frame，因此外层的 `welearn.sflep.com` 页面和课件 iframe `centercourseware.sflep.com` 都会运行。

## 安装用户脚本

1. 安装 Tampermonkey。
2. 打开 [`welearn-answer-helper.user.js`](./welearn-answer-helper.user.js) 的 Raw 地址并安装。
3. 刷新 WE Learn 页面。

## 使用

- 面板自动显示当前课件中的填空答案和选择题正确项。
- 顶部“填空 / 选择”可筛选题型。
- 点击一条答案只复制该条；“复制答案”按一行一个复制；“复制题解”包含题干。
- `Alt + A` 显示或隐藏面板，`Alt + S` 重新扫描。
- “调试”显示版本、iframe 数量、网络响应和候选答案来源。

## 支持范围

| 课件 | 题型 | 数据来源 |
| --- | --- | --- |
| 新版听说教程 | 填空、选择 | `et-blank .key`、`et-choice li.key` |
| 旧版静态课件 | 填空 | `[data-solution]` / 结果区 |
| 旧版静态课件 | 选择 | `ul[data-itemtype="options"] > li[data-solution]` |
| 通用页面 | 常见答案字段 | `data-answer`、`.correct`、隐藏答案字段、JSON、网络响应 |

听力原文、纯音频播放页和开放式口语录音没有统一的标准答案字段，工具不会伪造答案。

## 开发与构建

用户脚本是唯一源代码；扩展的 `extension/content.js` 由构建脚本生成：

```bash
npm run build
npm run check
npm test
```

修改 `welearn-answer-helper.user.js` 后，务必重新运行 `npm run build`，再提交生成的扩展文件。

## 目录

```text
welearn-answer-helper.user.js   # Tampermonkey 用户脚本 / 源文件
extension/manifest.json         # Edge / Chrome Manifest V3 扩展
extension/content.js            # 构建生成的扩展内容脚本
scripts/build-extension.mjs     # 用户脚本 -> 扩展构建脚本
```

## 已知限制

- 平台只把答案放进尚未加载的接口时，需要先打开对应练习页。
- `.key` 数据不存在、仅提供录音的开放题无法自动生成标准答案。
- 小题型或平台改版后，可展开“调试”查看是否抓到了新的 DOM 标记或响应字段。

## License

[MIT](./LICENSE)
