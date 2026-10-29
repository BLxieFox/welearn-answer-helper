# WE Learn 源码答案提取器

一个 Tampermonkey 用户脚本：读取 **WE Learn 视听说 / 综合教程** 课件页面源码里**本来就带着的答案字段**，在页面右下角用一个悬浮面板展示出来，支持一键复制。

> **只读提取，不会自动填空、不会自动提交。** 脚本不点击任何按钮、不修改任何输入框，也不调用平台的提交接口。

## 效果

打开任意一个练习页（填空 / 选择 / 长文本作答），右下角面板会自动列出这一页的题目和答案：

```
答案提取 10   重扫  复制  只答案  调试  清空  —

3. …grow is just as important, ▢ more important than ▢ what you are good at…
understanding
课件 填空 · Reading Task>Language Sense Enhancement>Task 1

4. ▢ and grow and that will only happen if you have goals ▢ what skills you want to ▢…
improve
课件 填空 · Reading Task>Language Sense Enhancement>Task 1
```

- **重扫**：手动重新扫描当前页面与 iframe
- **复制**：复制「题号 + 题干 → 答案」的完整清单
- **只答案**：仅复制答案，一行一个，方便对着空格逐个填
- **调试**：查看版本、抓到的网络响应、课程目录、每条候选的置信度来源
- **清空**：清空当前收集到的结果
- 单击面板里的任意一条 = 复制那条答案
- 快捷键：`Alt + A` 显示/隐藏面板，`Alt + S` 重扫

## 安装

1. 在 Edge / Chrome 里安装 [Tampermonkey](https://www.tampermonkey.net/) 扩展。
2. 打开本仓库里的 [`welearn-answer-helper.user.js`](./welearn-answer-helper.user.js)，点右上角 **Raw**。
   Tampermonkey 会自动拦截并弹出安装页，点「安装」即可。
3. 打开 WE Learn 课程页面，右侧面板出现即表示生效。

> Edge 里第一次使用需要在 `edge://extensions` 打开「允许用户脚本」，否则脚本不会运行。
> 如果页面里没出现面板，先确认扩展列表里 Tampermonkey 处于启用状态，再刷新页面。

## 支持范围

| 题型 | 课件里的标记 | 是否支持 |
| --- | --- | --- |
| 单项选择 | `[data-controltype="choice"]` + `ul[data-itemtype="options"] > li[data-solution]` | ✅ |
| 完形 / 填空 | `[data-controltype="filling"]` + `input[data-solution]` | ✅ |
| 长文本作答 | `[data-controltype="fillinglong"]` + `textarea[data-solution]` | ✅ |
| 阅读、听力、视频页 | 无答案字段 | — 面板显示 0 条 |

## 工作原理

课件（`centercourseware.sflep.com/.../unit_xx/mainN.html`）是静态 HTML，正确答案在生成页面时就已经写进了 DOM：

```html
<!-- 填空：答案在 data-solution 里，同时结果区也带着一份 -->
<div data-controltype="filling" data-id="u1_7_f1">
  <span data-itemtype="sn">1)</span>
  <div>
    <input type="text" data-itemtype="input" data-solution="Finding out">
    <div data-itemtype="result">Finding out</div>
  </div>
</div>

<!-- 选择：正确项带 data-solution 属性（值常常是空字符串，看的是属性存在与否） -->
<div data-controltype="choice" data-id="u1_6_1">
  <span data-itemtype="sn">1</span>
  <span data-itemtype="stem">题干…</span>
  <ul data-itemtype="options">
    <li data-solution="">A 正确项</li>
    <li>B 错误项</li>
  </ul>
</div>
```

脚本做的事情就是把这几个标记读出来，并且在读取时：

1. **优先走课件原生格式**（上面三种），命中后不再跑通用规则，避免误报；
2. 题干由空位所在容器序列化而来，其它空位显示为 `▢`，当前空位是 `①`，再截取前后各 50 字，所以每一条都能对上是哪一句；
3. 把 `data-controltype` 属于工具栏 / 音频 / 翻页 / 提交按钮之类的节点整棵跳过，不会把「Submit」「尚未提交」混进题干；
4. 子 frame 通过 `postMessage` 把结果汇总到外层页面，面板始终只有一个；
5. 通用兜底通道（`data-answer` / `.correct` / JSON 响应 / 正文里的「答案：」）只在课件原生格式一条都没命中时才会跑，用于兼容其它课程平台。

## 已知限制

- 面板只统计**当前打开的那个 SCO 页面**，切到别的练习页会自动重新扫描，不会缓存整单元的答案。
- 长文本作答题（`fillinglong`）给出的是参考答案全文，可能超过 300 字。
- 部分题目在源码里存在多个可接受答案，用 `/` 分隔（如 `adequate/enough`），按原样展示。
- 若平台后续改版把答案从静态 HTML 挪到接口里，脚本的通用通道（XHR / fetch 响应扫描）仍有机会抓到，但不保证。

## 免责声明

本项目仅用于**个人学习辅助**，方便对照参考答案复盘错题。使用本脚本产生的一切后果由使用者自行承担，请遵守所在学校与课程平台的使用规定，不要用于代替完成考核。

## License

[MIT](./LICENSE)
