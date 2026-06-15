const TRANSLATION_FILES = [
  "base_items_translations.json",
  "uniques_translations.json",
  "item_classes_translations.json",
  "skill_gems_translations.json",
  "passive_skill_tree_translations.json",
  "stats_translations.json"
];

let translationMap = null;
let parametricPatterns = [];

async function loadTranslations() {
  const map = {};
  for (let i = 0; i < TRANSLATION_FILES.length; i++) {
    try {
      const res = await fetch(chrome.runtime.getURL(TRANSLATION_FILES[i]));
      Object.assign(map, await res.json());
    } catch (e) {}
  }
  return map;
}

function buildParametricPatterns() {
  const keys = Object.keys(translationMap);
  for (let i = 0; i < keys.length; i++) {
    const en = keys[i];
    if (en.charCodeAt(0) === 123 || en.includes('{')) {
      const cn = translationMap[en];
      let regStr = en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
                     .replace(/\\\{(\d+)\\\}/g, '([\\d.+-]+%?|[IVXLCDM]+)');
      try {
        parametricPatterns.push({
          regex: new RegExp('^' + regStr + '$', 'i'),
          cn: cn
        });
      } catch (e) {}
    }
  }
}

function translateNodeText(node) {
  if (node._t) return;
  const txt = node.textContent;
  const trimmed = txt.trim();

  if (!trimmed || !/[a-zA-Z]/.test(trimmed)) return;
  node._t = 1;

  // 固定文本匹配
  if (translationMap[trimmed] !== undefined) {
    const translated = translationMap[trimmed];
    node.textContent = txt.replace(trimmed, `${translated}（${trimmed}）`);
    return;
  }

  // 参数化文本匹配
  for (let i = 0; i < parametricPatterns.length; i++) {
    const p = parametricPatterns[i];
    const match = trimmed.match(p.regex);
    if (match) {
      let res = p.cn;
      for (let j = 1; j < match.length; j++) {
        res = res.replace(/{(\d+)}/, match[j]);
      }
      node.textContent = txt.replace(trimmed, res);
      return;
    }
  }
}

function translateTextNodes(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node._t) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      const tag = parent.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || parent.isContentEditable) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  while (walker.nextNode()) translateNodeText(walker.currentNode);
}

function startObserving() {
  const pending = new Set();
  let timer = null;

  const run = () => {
    observer.disconnect();
    pending.forEach(node => {
      if (node.isConnected) translateTextNodes(node);
    });
    pending.clear();
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  };

  const observer = new MutationObserver(mutations => {
    for (let i = 0; i < mutations.length; i++) {
      const m = mutations[i];
      if (m.type === 'childList') {
        const nodes = m.addedNodes;
        for (let j = 0; j < nodes.length; j++) {
          const n = nodes[j];
          if (n.nodeType === 1) {
            pending.add(n);
          } else if (n.nodeType === 3 && n.parentElement) {
            pending.add(n.parentElement);
          }
        }
      } else if (m.type === 'characterData') {
        const parent = m.target.parentElement;
        if (parent) {
          delete m.target._t;
          pending.add(parent);
        }
      }
    }
    if (pending.size > 0) {
      clearTimeout(timer);
      timer = setTimeout(run, 40);
    }
  });

  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
}

(async () => {
  translationMap = await loadTranslations();
  buildParametricPatterns();
  translateTextNodes(document.body || document.documentElement);
  startObserving();
})();