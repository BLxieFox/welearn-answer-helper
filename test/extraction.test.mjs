import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { JSDOM } from "jsdom";

const helperSource = await readFile(
  new URL("../welearn-answer-helper.user.js", import.meta.url),
  "utf8",
);

function createPage(body) {
  const dom = new JSDOM(
    `<!doctype html><html><body>${body}</body></html>`,
    {
      runScripts: "dangerously",
      url: "https://centercourseware.sflep.com/test/index.html",
      pretendToBeVisual: true,
    },
  );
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
