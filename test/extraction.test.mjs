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
  return dom.window.document
    .querySelector("#wl-answer-helper-host")
    .shadowRoot.querySelector(".list").textContent;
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

  await new Promise((resolve) => setTimeout(resolve, 40));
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

  await new Promise((resolve) => setTimeout(resolve, 40));
  const text = panelText(dom);
  const input = dom.window.document.querySelector("input");

  assert.match(text, /improve/);
  assert.equal(input.value, "");
});
