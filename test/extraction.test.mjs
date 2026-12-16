import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { JSDOM } from "jsdom";

const helperSource = await readFile(
  new URL("../welearn-answer-helper.user.js", import.meta.url),
  "utf8",
);

function createPage(body, beforeEvaluation) {
  const dom = new JSDOM(
    `<!doctype html><html><body>${body}</body></html>`,
    {
      runScripts: "dangerously",
      url: "https://centercourseware.sflep.com/test/index.html",
      pretendToBeVisual: true,
    },
  );
  beforeEvaluation?.(dom.window);
  dom.window.eval(helperSource);
  return dom;
}

function panelText(dom) {
  return dom.window.document.querySelector("#wl-answer-helper-host")
    ?.shadowRoot.querySelector(".list").textContent ?? "";
}

function panelItems(dom) {
  const panel = dom.window.document.querySelector("#wl-answer-helper-host")?.shadowRoot;
  return Array.from(panel?.querySelectorAll(".item") ?? [], (row) => ({
    question: row.querySelector(".q").textContent,
    answer: row.querySelector(".a").textContent,
  }));
}

function panel(dom) {
  return dom.window.document.querySelector("#wl-answer-helper-host")?.shadowRoot;
}

async function waitFor(check) {
  for (let i = 0; i < 50; i++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail("Expected answers did not appear before the scan deadline");
}

test("extracts listening-course fills and choices from .key", async (t) => {
  const dom = createPage(`
    <main>
      <h2>Listening Tasks - Conversation 2</h2>
      <p>Unit 4 Telephoning / Part B</p>
      <et-item>
        <et-stem>
          <div class="video-js">
            <ul class="vjs-menu-content"><li>1.2x</li><li>0.8x</li></ul>
          </div>
          <et-choice et-index="1">
            <div class="wrapper">
              <ol>
                <li class="chosen key">A hotel receptionist and a guest.</li>
                <li>A hotel receptionist and a travel agent.</li>
              </ol>
            </div>
          </et-choice>
          <h4>Questions for Exercise 1</h4>
          <ol><li>Who are the speakers?</li></ol>
          <p>Office number:
            <et-blank>
              <span class="blank" contenteditable="true"></span>
              <span class="key">612-930-9608</span>
            </et-blank>
          </p>
        </et-stem>
      </et-item>
    </main>
  `);
  t.after(() => dom.window.close());

  await waitFor(() => panelText(dom).includes("612-930-9608"));
  const text = panelText(dom);

  assert.match(text, /A\. A hotel receptionist and a guest\./);
  assert.match(text, /Who are the speakers\?/);
  assert.match(text, /612-930-9608/);
  assert.match(text, /听说教程 · 选择/);
  assert.match(text, /听说教程 · 填空/);
});

test("keeps legacy data-solution extraction and does not fill inputs", async (t) => {
  const dom = createPage(`
    <main>
      <div data-controltype="filling">
        <span data-itemtype="sn">7.</span>
        <p>She wants to <input type="text" value="" data-solution="improve"> her skills.</p>
      </div>
    </main>
  `);
  t.after(() => dom.window.close());

  await waitFor(() => panelText(dom).includes("improve"));
  const text = panelText(dom);
  const input = dom.window.document.querySelector("input");

  assert.match(text, /improve/);
  assert.equal(input.value, "");
});

test("scans explicit fallback answers beside native questions without duplicating native markers", async (t) => {
  const dom = createPage(`
    <main>
      <p>Pick a berry: <et-blank data-answer="blueberry"><span class="blank"></span><span class="key">blueberry</span></et-blank></p>
      <p>Pick a flower: <et-blank data-answer="tulip"><span class="blank"></span></et-blank></p>
      <section><p>Pick a fruit:</p><span data-answer="orange">Alternative format</span></section>
      <section><p>What is zero?</p><span data-answer="0"></span></section>
      <section><p>Try a place:</p><span class="correct-answer">library</span></section>
      <p>Correct Answer: maple</p>
      <input type="text" name="studentAnswer" value="not-a-key">
      <span data-correct="false">not-correct</span>
    </main>`);
  t.after(() => dom.window.close());
  await waitFor(() => panelText(dom).includes("blueberry"));
  assert.deepEqual(panelItems(dom).map(({ answer }) => answer).sort(),
    ["0", "blueberry", "library", "maple", "orange", "tulip"]);
});

test("keeps distinct marked fields in a legacy multi-blank control, including zero and one", async (t) => {
  const dom = createPage(`
    <main>
      <div data-controltype="filling">
        <span data-itemtype="sn">2.</span>
        <p>First <input data-itemtype="input" data-solution="0" value="untouched">
        and second <input data-itemtype="input" data-solution="1">.</p>
        <input data-itemtype="input">
        <div data-itemtype="result">Shared result must not be assigned to an individual blank.</div>
      </div>
      <div data-controltype="fillinglong">
        <p>Give another example: <textarea data-itemtype="textarea"></textarea></p>
        <div data-itemtype="result">result-only</div>
      </div>
    </main>`);
  t.after(() => dom.window.close());
  await waitFor(() => panelText(dom).includes("result-only"));
  const items = panelItems(dom);
  assert.deepEqual(items.map(({ answer }) => answer), ["0", "1", "result-only"]);
  assert.match(items[0].question, /First ① and second ▢/);
  assert.match(items[1].question, /First ▢ and second ①/);
  assert.deepEqual([...dom.window.document.querySelectorAll("input, textarea")].map((field) => field.value),
    ["untouched", "", "", ""]);
});

test("keeps a single legacy blank whose solution is a sibling marker", async (t) => {
  const dom = createPage(`
    <div data-controltype="filling">
      <p>Give a truth value: <input data-itemtype="input" value=""></p>
      <span data-solution="False" hidden></span>
    </div>`);
  t.after(() => dom.window.close());
  await waitFor(() => panelText(dom).includes("False"));
  assert.deepEqual(panelItems(dom), [{ question: "Give a truth value: ①", answer: "False" }]);
});

test("resolves choice numbering and prompts within each exercise and reads nested key marks", async (t) => {
  const dom = createPage(`
    <main>
      <et-item>
        <h4>Questions for Exercise 1</h4><ol><li>What color is the coat?</li></ol>
        <et-choice><ol><li class="chosen">Black</li><li class="key">Blue</li></ol></et-choice>
      </et-item>
      <et-item>
        <h4>Questions for Exercise 2</h4><ol><li>Where is the station?</li></ol>
        <et-choice><ol><li>Behind the museum<ul><li class="key">Unrelated nested item</li></ul></li>
        <li><label class="key">Near the bridge</label></li></ol></et-choice>
      </et-item>
    </main>`);
  t.after(() => dom.window.close());
  await waitFor(() => panelText(dom).includes("Blue"));
  assert.deepEqual(panelItems(dom), [
    { question: "1. What color is the coat?", answer: "B. Blue" },
    { question: "1. Where is the station?", answer: "B. Near the bridge" },
  ]);
});

test("rescans when only an answer attribute changes", async (t) => {
  const dom = createPage('<p>Fill this:<span data-answer=""></span></p>');
  t.after(() => dom.window.close());
  await waitFor(() => Boolean(dom.window.document.querySelector("#wl-answer-helper-host")));
  dom.window.document.querySelector("[data-answer]").setAttribute("data-answer", "late attribute");
  await waitFor(() => panelText(dom).includes("late attribute"));
  assert.deepEqual(panelItems(dom).map(({ answer }) => answer), ["late attribute"]);
});

test("rescans when only the existing answer text node changes", async (t) => {
  const dom = createPage('<p>Fill that:<et-blank><span class="blank"></span><span class="key"> </span></et-blank></p>');
  t.after(() => dom.window.close());
  await waitFor(() => Boolean(dom.window.document.querySelector("#wl-answer-helper-host")));
  dom.window.document.querySelector(".key").firstChild.data = "late text";
  await waitFor(() => panelText(dom).includes("late text"));
  assert.deepEqual(panelItems(dom).map(({ answer }) => answer), ["late text"]);
});

test("shows only the active U6-style tab and matches choice prompts from the same item's Script", async (t) => {
  const expectedFills = ["alpha", "beta", "gamma", "delta", "echo", "foxtrot", "golf", "hotel", "india", "juliet"];
  const blanks = expectedFills.map((answer, i) => `word ${i + 1} <et-blank>
    <span class="wrapper checked ${i < 7 ? "correct" : ""}">
      <span class="blank">learner response</span><span class="key visible">${answer}</span>
    </span></et-blank>`).join(" and ");
  const dom = createPage(`
    <header><h1>Listening Course</h1></header>
    <div class="sco">
      <et-task-title><h2>Listening Tasks – A Conversation</h2></et-task-title>
      <et-item>
        <et-tab>
          <ul><li>Word Bank</li><li class="active">Exercise 1</li><li>Exercise 2</li></ul>
          <tab class="ng-hide"><et-wordbank><span class="key">Not a question</span></et-wordbank></tab>
          <tab><et-stem>
            <et-audio><div class="video-js"><p>Video Player is loading.</p><ul><li>Playback rate</li></ul></div></et-audio>
            <et-choice et-index="1"><div class="wrapper"><ol><li>No</li><li class="chosen key">First key</li></ol></div></et-choice>
            <et-choice et-index="2"><div class="wrapper"><ol><li class="key">Second key</li><li class="chosen">Wrong</li></ol></div></et-choice>
            <input type="hidden" name="answer-late" value="">
          </et-stem></tab>
          <tab class="ng-hide"><et-stem><p>Review ${blanks} in order.</p></et-stem></tab>
        </et-tab>
        <et-reference><p data-answer="Unscoped reference">Not part of the exercise</p></et-reference>
        <et-script><div class="content"><div>
          <h4>Questions for Exercise 2</h4><ol><li>Wrong exercise sentence?</li></ol>
          <h4>Questions for Exercise 1</h4><ol><li>What is the topic?</li><li>Who answered the call?</li></ol>
        </div></div></et-script>
      </et-item>
    </div>
    <script type="application/json">{"correctAnswer":"stale inline text"}</script>`);
  t.after(() => dom.window.close());
  const choices = [
    { question: "1. What is the topic?", answer: "B. First key" },
    { question: "2. Who answered the call?", answer: "A. Second key" },
  ];
  await waitFor(() => panelItems(dom).length > 0);
  assert.deepEqual(panelItems(dom), choices);
  const doc = dom.window.document;
  const shadow = doc.querySelector("#wl-answer-helper-host").shadowRoot;
  const activate = (n) => {
    doc.querySelectorAll("et-tab > ul > li").forEach((item, i) => item.classList.toggle("active", n === i));
    doc.querySelectorAll("et-tab > tab").forEach((panel, i) => panel.classList.toggle("ng-hide", n !== i));
  };

  shadow.querySelector('[data-filter="choice"]').click();
  activate(2);
  doc.querySelector('[name="answer-late"]').value = "hidden late result";
  await waitFor(() => panelItems(dom).length === expectedFills.length);
  assert.deepEqual(panelItems(dom).map(({ answer }) => answer), expectedFills);
  for (const [i, { question }] of panelItems(dom).entries()) {
    assert.ok(question.startsWith(`${i + 1}. `) && question.includes("①"));
    assert.doesNotMatch(question, /learner response|Video Player/);
  }
  assert.equal(shadow.querySelector('[data-filter].active').dataset.filter, "all");
  assert.equal(shadow.querySelector('[data-filter="choice"]').disabled, true);

  activate(0);
  await waitFor(() => panelItems(dom).length === 0);
  doc.querySelector('[name="answer-late"]').value = "";
  activate(1);
  await waitFor(() => panelItems(dom).length > 0);
  assert.deepEqual(panelItems(dom), choices);
  doc.querySelector("et-script").remove();
  await waitFor(() => panelItems(dom)[0]?.question === "1. 选择题");
  assert.deepEqual(panelItems(dom).map(({ question }) => question), ["1. 选择题", "2. 选择题"]);
});

test("replaces cross-origin course frame reports, including empty reports and detached frames", async (t) => {
  const dom = createPage('<p data-answer="Shell data is not course data">Shell</p><iframe id="contentFrame"></iframe>');
  t.after(() => dom.window.close());
  const { window } = dom;
  await waitFor(() => Boolean(window.document.querySelector("#wl-answer-helper-host")));
  const frame = window.document.querySelector("iframe");
  const source = frame.contentWindow;
  Object.defineProperty(frame, "contentDocument", { value: null });
  const origin = "https://centercourseware.sflep.com";
  const report = (items) => window.dispatchEvent(new window.MessageEvent("message", {
    origin, source, data: { __wlAnswer: 2, url: `${origin}/test/index.html`, items },
  }));
  const old = { kind: "听说教程 · 选择", question: "Old question?", answer: "A. Old" };
  const current = { kind: "听说教程 · 填空", question: "New question?", answer: "new" };
  report([old]);
  await waitFor(() => panelItems(dom)[0]?.answer === old.answer);
  report([current]);
  await waitFor(() => panelItems(dom)[0]?.answer === current.answer);
  assert.deepEqual(panelItems(dom), [{ question: current.question, answer: current.answer }]);
  report([]);
  await waitFor(() => panelItems(dom).length === 0);
  report([current]);
  await waitFor(() => panelItems(dom)[0]?.answer === current.answer);
  frame.dispatchEvent(new window.Event("load"));
  await waitFor(() => panelItems(dom).length === 0);
  report([current]);
  await waitFor(() => panelItems(dom)[0]?.answer === current.answer);
  frame.remove();
  await waitFor(() => !panelItems(dom).some(({ answer }) => answer === current.answer));
  assert.deepEqual(panelItems(dom).map(({ answer }) => answer), ["Shell data is not course data"]);
});

test("uses only the DOM version of a visible same-origin frame's exercise", async (t) => {
  const dom = createPage('<iframe id="contentFrame"></iframe>');
  t.after(() => dom.window.close());
  const { window } = dom;
  const frame = window.document.querySelector("iframe");
  frame.contentDocument.body.innerHTML = '<p>Pick a sample: <et-blank><span class="blank"></span><span class="key">marker</span></et-blank></p>';
  await waitFor(() => panelItems(dom)[0]?.answer === "marker");
  window.dispatchEvent(new window.MessageEvent("message", {
    origin: window.location.origin, source: frame.contentWindow,
    data: { __wlAnswer: 2, url: window.location.href,
      items: [{ answer: "marker", question: "Wrong prompt", kind: "听说教程 · 填空", score: 121 }] },
  }));
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.deepEqual(panelItems(dom), [{ question: "1. Pick a sample: ①", answer: "marker" }]);
});

test("preserves legacy received JSON fallback but suppresses it in a tabbed course", async (t) => {
  const dom = createPage("<main></main>", (window) => {
    window.fetch = async () => ({
      headers: { get: () => "application/json" },
      clone: () => ({ text: async () => '{"correctAnswer":"legacy key"}' }),
    });
  });
  t.after(() => dom.window.close());
  await dom.window.fetch("/fixtures/review");
  await waitFor(() => panelItems(dom)[0]?.answer === "legacy key");
  dom.window.document.querySelector("main").innerHTML = "<et-tab><tab>Word Bank</tab></et-tab>";
  await waitFor(() => panelItems(dom).length === 0);
  const shadow = dom.window.document.querySelector("#wl-answer-helper-host").shadowRoot;
  shadow.querySelector('[data-act="scan"]').click();
  assert.deepEqual(panelItems(dom), []);
});

test("one-click fill writes native, editable, and choice controls without submitting", async (t) => {
  const dom = createPage(`
    <et-tab><tab>
      <p>Office: <et-blank><span class="wrapper">
        <span class="blank" contenteditable="true"></span><span class="key">receptionist</span>
      </span></et-blank></p>
      <p>How old is Laura?</p>
      <et-choice et-index="1"><ol><li>Twenty</li><li class="key">Twenty-nine</li></ol></et-choice>
      <div data-controltype="filling"><p>City: <input data-solution="Madrid" value=""></p></div>
      <button type="submit">Submit</button>
    </tab></et-tab>`);
  t.after(() => dom.window.close());
  await waitFor(() => panelItems(dom).length >= 3);
  let submitted = false;
  dom.window.document.querySelector('button[type="submit"]').addEventListener("click", () => { submitted = true; });

  panel(dom).querySelector('[data-act="fill"]').click();
  await waitFor(() => dom.window.document.querySelector(".blank").textContent === "receptionist");
  assert.equal(dom.window.document.querySelector("input").value, "Madrid");
  assert.equal(dom.window.document.querySelectorAll("et-choice li")[1].classList.contains("chosen"), true);
  assert.equal(submitted, false);
});

test("AI action sends the active field model and fills strict JSON answers", async (t) => {
  let requestBody = null;
  let authorization = "";
  const dom = createPage(`
    <et-tab><tab>
      <h2>Conversation</h2>
      <p>Laura works as a <et-blank><span class="wrapper"><span class="blank" contenteditable="true"></span><span class="key"></span></span></et-blank>.</p>
      <p>Which city did she visit?</p>
      <et-choice et-index="1"><ol><li>Rome</li><li>Madrid</li></ol></et-choice>
      <et-script><p>Laura is a receptionist and traveled to Madrid.</p></et-script>
    </tab></et-tab>`, (window) => {
    window.localStorage.setItem("welearn.answerHelper.aiSettings.v1", JSON.stringify({
      provider: "deepseek", endpoint: "https://api.deepseek.com/chat/completions",
      model: "deepseek-chat", apiKey: "test-key"
    }));
    window.GM_xmlhttpRequest = (options) => {
      requestBody = JSON.parse(options.data);
      authorization = options.headers.Authorization;
      const user = JSON.parse(requestBody.messages[1].content);
      const answers = user.fields.map((field) => ({
        id: field.id, answer: field.type === "choice" ? "B" : "receptionist", confidence: 0.96,
      }));
      const content = JSON.stringify({ answers });
      options.onload({ status: 200, responseText: JSON.stringify({ choices: [{ message: { content } }] }) });
    };
  });
  t.after(() => dom.window.close());
  await waitFor(() => Boolean(panel(dom)));
  panel(dom).querySelector('[data-act="ai"]').click();
  await waitFor(() => dom.window.document.querySelector(".blank").textContent === "receptionist");
  // Legacy official preset should migrate without requiring the key again.
  assert.equal(requestBody.model, "deepseek-flash");
  assert.equal(authorization, "Bearer test-key");
  assert.match(requestBody.messages[1].content, /receptionist and traveled to Madrid/);
  assert.equal(dom.window.document.querySelectorAll("et-choice li")[1].classList.contains("chosen"), true);
  await waitFor(() => panelItems(dom).some(({ answer }) => answer === "B. Madrid"));
});

test("settings use provider presets while keeping the saved key out of the panel markup", async (t) => {
  const dom = createPage("<main></main>", (window) => {
    window.localStorage.setItem("welearn.answerHelper.aiSettings.v1", JSON.stringify({
      provider: "deepseek", endpoint: "https://api.deepseek.com/chat/completions",
      model: "deepseek-chat", apiKey: "very-secret-key"
    }));
  });
  t.after(() => dom.window.close());
  await waitFor(() => Boolean(panel(dom)));
  panel(dom).querySelector('[data-act="settings"]').click();
  const select = panel(dom).querySelector('[data-setting="provider"]');
  select.value = "openai";
  select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  assert.equal(panel(dom).querySelector('[data-setting="model"]').value, "gpt-4o-mini");
  assert.equal(panel(dom).querySelector('[data-setting="apiKey"]').value, "");
  assert.doesNotMatch(panel(dom).innerHTML, /very-secret-key/);
});

test("AI opens usable defaults, reports errors and accepts a retry with a JSON array", async (t) => {
  let calls = 0;
  const dom = createPage('<et-blank><span class="blank" contenteditable="true"></span></et-blank>', (window) => {
    window.GM_xmlhttpRequest = (options) => {
      if (++calls === 1) return options.onload({ status: 401, responseText: "invalid key" });
      const { fields } = JSON.parse(JSON.parse(options.data).messages[1].content);
      const content = JSON.stringify([{ id: fields[0].id, answer: "retry" }]);
      options.onload({ status: 200, responseText: JSON.stringify({ choices: [{ message: { content } }] }) });
    };
  });
  t.after(() => dom.window.close());
  await waitFor(() => Boolean(panel(dom)));
  const ai = panel(dom).querySelector('[data-act="ai"]');
  ai.click();
  assert.equal(panel(dom).querySelector('[data-setting="model"]').value, "deepseek-flash");
  panel(dom).querySelector('[data-setting="apiKey"]').value = "test-key";
  panel(dom).querySelector('[data-act="save-settings"]').click();
  ai.click();
  await waitFor(() => !ai.disabled);
  assert.match(panel(dom).querySelector(".status").textContent, /401/);
  ai.click();
  await waitFor(() => !ai.disabled);
  assert.equal(calls, 2);
  assert.equal(dom.window.document.querySelector(".blank").textContent, "retry");
});

test("AI ignores unrelated frames and unlocks controls after a failed request", async (t) => {
  let calls = 0;
  const dom = createPage('<iframe src="https://example.org/"></iframe><et-blank><input></et-blank>', (window) => {
    window.localStorage.setItem("welearn.answerHelper.aiSettings.v1", JSON.stringify({ apiKey: "test-key" }));
    window.GM_xmlhttpRequest = (options) => {
      calls++;
      options.ontimeout();
    };
  });
  t.after(() => dom.window.close());
  await waitFor(() => Boolean(panel(dom)));
  panel(dom).querySelector('[data-act="ai"]').click();
  await waitFor(() => !panel(dom).querySelector('[data-act="fill"]').disabled);
  assert.equal(calls, 1);
  assert.match(panel(dom).querySelector(".status").textContent, /超时/);
});

test("extension bridge uses the custom model and preserves known answers", async (t) => {
  const bridge = await readFile(new URL("../extension/bridge.js", import.meta.url), "utf8");
  const background = await readFile(new URL("../extension/background.js", import.meta.url), "utf8");
  let request;
  const dom = createPage(`
    <et-blank><input><span class="key">original</span></et-blank>
    <et-blank><input></et-blank>`, (window) => {
    window.localStorage.setItem("welearn.answerHelper.aiSettings.v1", JSON.stringify({
      provider: "custom", endpoint: "https://example.org/v1/chat/completions",
      model: "deepseek-chat", apiKey: "test-key"
    }));
    // jsdom does not populate the source or origin on postMessage.
    window.postMessage = (data, origin) => {
      if (origin !== window.location.origin) return;
      window.dispatchEvent(new window.MessageEvent("message", { data, origin, source: window }));
    };
    let listener;
    const runtime = {
      onMessage: { addListener(fn) { listener = fn; } },
      sendMessage(message, respond) {
        listener(message, { tab: { url: window.location.href } }, respond);
      }
    };
    const fetch = async (url, options) => {
      request = { url, ...JSON.parse(options.body) };
      const { fields } = JSON.parse(request.messages[1].content);
      const content = JSON.stringify({ answers: fields.map(({ id }) => ({ id, answer: "new" })) });
      return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content } }] }) };
    };
    new Function("chrome", "fetch", background)({ runtime }, fetch);
    window.Function("chrome", bridge)({ runtime });
  });
  t.after(() => dom.window.close());
  await waitFor(() => Boolean(panel(dom)));
  panel(dom).querySelector('[data-act="ai"]').click();
  await waitFor(() => !panel(dom).querySelector('[data-act="ai"]').disabled);
  assert.equal(request?.url, "https://example.org/v1/chat/completions");
  assert.equal(request.model, "deepseek-chat");
  assert.deepEqual(Array.from(dom.window.document.querySelectorAll("et-blank input"), el => el.value),
    ["original", "new"]);
});
