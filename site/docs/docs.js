const $ = (id) => document.getElementById(id);
const html = document.documentElement;
const base = document.body.dataset.root;
const L = (ko, en) => (html.lang === "ko" ? ko : en);
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

// 움직이는 화면: 보일 때만 재생하고, 사용자가 멈추면 그대로 둔다.
const clips = [...document.querySelectorAll("video")];
const seen = new IntersectionObserver((entries) =>
  entries.forEach(({ target, isIntersecting }) => {
    if (isIntersecting && !target.parentElement.classList.contains("off")) target.play().catch(() => {});
    else target.pause();
  }),
);
const label = (v) => {
  const off = v.parentElement.classList.contains("off");
  v.nextElementSibling.textContent = off ? L("재생", "Play") : L("멈추기", "Pause");
};
clips.forEach((v) => {
  if (calm) v.parentElement.classList.add("off");
  v.nextElementSibling.onclick = () => {
    v.parentElement.classList.toggle("off") ? v.pause() : v.play().catch(() => {});
    label(v);
  };
});

function speak(lang) {
  html.lang = lang;
  $("lang").textContent = L("English", "한국어");
  $("lang").lang = L("en", "ko");
  $("q").placeholder = L("무엇을 찾으세요?", "What are you looking for?");
  clips.forEach((v) => {
    const file = `${base}/media/${v.dataset.clip}-${lang}`;
    v.poster = `${file}.jpg`;
    v.src = `${file}.mp4`;
    v.setAttribute("aria-label", v.closest("figure").querySelector(`figcaption [lang=${lang}]`).textContent);
    label(v);
    seen.unobserve(v);
    seen.observe(v);
  });
}
$("lang").onclick = () => {
  const lang = L("en", "ko");
  try {
    localStorage.setItem("reynr.lang", lang);
  } catch {}
  speak(lang);
};

document.querySelectorAll(".copy").forEach((b) => {
  const own = b.innerHTML;
  b.onclick = async () => {
    const pre = b.previousElementSibling;
    try {
      await navigator.clipboard.writeText(pre.textContent);
      b.textContent = L("복사됨", "Copied");
    } catch {
      getSelection().selectAllChildren(pre);
      b.textContent = L("선택됨", "Selected");
    }
    setTimeout(() => (b.innerHTML = own), 1600);
  };
});

$("menu").onclick = () => $("menu").setAttribute("aria-expanded", $("side").classList.toggle("open"));

const links = [...document.querySelectorAll(".toc a")];
const heads = links.map((a) => $(a.hash.slice(1)));
function mark() {
  const end = innerHeight + scrollY >= document.body.scrollHeight - 40;
  let now = end ? heads.length - 1 : 0;
  if (!end) heads.forEach((h, i) => h.getBoundingClientRect().top < 160 && (now = i));
  links.forEach((a, i) => a.classList.toggle("on", i === now));
}
addEventListener("scroll", mark, { passive: true });

// 검색: 제목이 맞는 것을 먼저 보여 준다.
let sel = 0;
function search() {
  const words = $("q").value.toLowerCase().split(/\s+/).filter(Boolean);
  const found = window.DOCS.map((d) => {
    const [page, head, text] = d[html.lang];
    const title = `${page} ${head}`.toLowerCase();
    const all = `${title} ${text.toLowerCase()}`;
    const score = words.every((w) => all.includes(w)) ? 1 + words.filter((w) => title.includes(w)).length : 0;
    return { url: d.url, page, head, text, score };
  }).filter((d) => (words.length ? d.score : !d.head));
  found.sort((a, b) => b.score - a.score);
  sel = 0;
  $("hits").replaceChildren(
    ...found.slice(0, words.length ? 8 : 20).map((d, i) => {
      const a = document.createElement("a");
      const b = document.createElement("b");
      a.href = `${base}/${d.url}`;
      a.className = i ? "" : "sel";
      b.textContent = d.head || d.page;
      const at = words.length ? Math.max(0, d.text.toLowerCase().indexOf(words[0]) - 24) : 0;
      a.append(b, (d.head ? `${d.page}: ` : "") + (at ? "…" : "") + d.text.slice(at, at + 90) + (d.text.length > at + 90 ? "…" : ""));
      a.onclick = () => $("search").close();
      return a;
    }),
  );
  if (!found.length) {
    const none = document.createElement("p");
    none.textContent = L("찾은 내용이 없습니다.", "Nothing found.");
    $("hits").append(none);
  }
}
function find() {
  if ($("search").open) return;
  $("q").value = "";
  search();
  $("search").showModal();
}
$("find").onclick = find;
$("find").setAttribute("aria-label", "Search");
$("findkey").textContent = /Mac|iP/.test(navigator.platform) ? "⌘K" : "Ctrl K";
$("q").oninput = search;
// onclick이 false를 돌려주면 안쪽 링크의 이동이 막히므로 값을 돌려주지 않는다.
$("search").onclick = (e) => {
  if (e.target === $("search")) $("search").close();
};
$("search").onkeydown = (e) => {
  const hits = [...$("hits").querySelectorAll("a")];
  if (!hits.length || e.isComposing) return;
  if (e.key === "Enter" && e.target === $("q")) hits[sel].click();
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  e.preventDefault();
  sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length;
  hits.forEach((a, i) => a.classList.toggle("sel", i === sel));
  hits[sel].scrollIntoView({ block: "nearest" });
};
addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    find();
  }
});

fetch("https://api.github.com/repos/reynrhq/reynr")
  .then((r) => r.json())
  .then(({ stargazers_count: n }) => {
    if (n >= 100) {
      $("stars").textContent = n < 1000 ? n : (n / 1000).toFixed(1).replace(".0", "") + "k";
      $("stars").className = "";
    }
  })
  .catch(() => {});

speak(html.lang);
mark();
