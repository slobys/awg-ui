(() => {
  const $ = selector => document.querySelector(selector);
  const root = document.documentElement;
  const theme = $('#theme');
  const menu = $('#menu');
  const chapters = $('#chapters');
  const search = $('#search');
  const input = search.querySelector('input');
  const results = $('#matches');
  const viewer = $('#viewer');
  let selected = 0;

  function applyTheme(value) {
    root.dataset.theme = value;
    theme.setAttribute('aria-label', value === 'dark' ? '切换到浅色模式' : '切换到深色模式');
  }
  applyTheme(root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  theme.onclick = () => {
    applyTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
    try { localStorage.setItem('awg-docs-theme', root.dataset.theme); } catch {}
  };

  function navigation(open) {
    menu.setAttribute('aria-expanded', String(open));
    menu.setAttribute('aria-label', open ? '关闭导航' : '打开导航');
    $('#shade').hidden = !open;
    $('main').inert = open;
    if (open) chapters.querySelector('[aria-current]').focus();
  }
  menu.onclick = () => navigation($('#shade').hidden);
  $('#shade').onclick = () => navigation(false);
  matchMedia('(max-width: 820px)').onchange = () => navigation(false);
  const active = chapters.querySelector('[aria-current]');
  if (active.offsetTop + active.offsetHeight > chapters.clientHeight) {
    chapters.scrollTop = active.offsetTop - chapters.clientHeight / 2;
  }

  const toc = [...document.querySelectorAll('aside nav a')];
  const headings = [...document.querySelectorAll('article h2')];
  function highlight() {
    const threshold = $('header').offsetHeight + 45;
    const atEnd = window.scrollY + innerHeight >= root.scrollHeight - 2;
    let index = atEnd ? headings.length - 1 : 0;
    if (!atEnd) headings.forEach((h, i) => { if (h.getBoundingClientRect().top < threshold) index = i; });
    toc.forEach((a, i) => {
      if (i === index) a.setAttribute('aria-current', 'location');
      else a.removeAttribute('aria-current');
    });
  }
  window.addEventListener('scroll', highlight, {passive: true});
  window.addEventListener('load', highlight);
  window.addEventListener('resize', highlight);
  highlight();

  function choose(i) {
    const links = results.children;
    if (!links.length || links[0].tagName !== 'A') return;
    links[selected]?.removeAttribute('aria-current');
    selected = (i + links.length) % links.length;
    links[selected].setAttribute('aria-current', 'true');
    links[selected].scrollIntoView({block: 'nearest'});
  }
  function lookup() {
    const words = input.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const found = [];
    for (const [url, page, heading, text] of window.awgDocs) {
      const name = heading ? page + ' › ' + heading : page;
      const label = name.toLowerCase();
      const body = text.toLowerCase();
      if (!words.length && heading) continue;
      if (!words.every(word => label.includes(word) || body.includes(word))) continue;
      const score = words.filter(word => label.includes(word)).length;
      const first = words.find(word => body.includes(word));
      const start = first ? Math.max(0, body.indexOf(first) - 23) : 0;
      const snippet = (start ? '…' : '') + text.slice(start, start + 85) + (text.length > start + 85 ? '…' : '');
      found.push({url, name, snippet, score});
    }
    results.replaceChildren();
    selected = 0;
    for (const {url, name, snippet} of found.sort((a, b) => b.score - a.score)) {
      const link = document.createElement('a');
      link.href = url;
      link.textContent = name;
      const preview = document.createElement('small');
      preview.textContent = snippet;
      link.append(preview);
      results.append(link);
    }
    $('.hint span').textContent = words.length ? '找到 ' + found.length + ' 条结果' : '浏览全部章节';
    if (!found.length) {
      const empty = document.createElement('p');
      empty.textContent = '没有找到相关内容。试试「分流」「端口」或「备份」。';
      results.append(empty);
    } else choose(0);
  }
  $('#find').onclick = () => {
    navigation(false);
    search.showModal();
    input.value = '';
    input.focus();
    lookup();
  };
  input.oninput = lookup;
  input.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === 'Enter') {
      // Closing the dialog restores focus. Enter must not click that button as well.
      e.preventDefault();
      results.querySelector('[aria-current]')?.click();
    }
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      choose(selected + (e.key === 'ArrowDown' ? 1 : -1));
    }
  };
  results.onclick = e => { if (e.target.closest('a')) search.close(); };
  document.onkeydown = e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (!viewer.open && !search.open) $('#find').click();
    }
    if (e.key === 'Escape' && !$('#shade').hidden) {
      navigation(false);
      menu.focus();
    }
  };
  for (const dialog of [search, viewer]) {
    dialog.querySelector('.close').onclick = () => dialog.close();
    dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
  }
  for (const table of document.querySelectorAll('article table')) {
    const headers = [...table.querySelectorAll('th')];
    if (headers.length < 3) continue;
    table.classList.add('wide');
    for (const row of table.tBodies[0].rows) {
      for (const cell of row.cells) cell.dataset.label = headers[cell.cellIndex].textContent;
    }
  }
  viewer.onclose = () => viewer.querySelector('img')?.remove();
  for (const img of document.querySelectorAll('article img')) {
    const button = document.createElement('button');
    button.className = 'zoom';
    button.setAttribute('aria-label', '放大图片 · ' + img.alt);
    img.replaceWith(button);
    button.append(img);
    button.onclick = () => {
      viewer.append(img.cloneNode());
      viewer.showModal();
      viewer.scrollTo(0, 0);
    };
  }
  for (const code of document.querySelectorAll('pre code')) {
    const button = document.createElement('button');
    button.className = 'copy';
    button.textContent = '复制';
    code.after(button);
    button.onclick = async () => {
      try {
        await navigator.clipboard.writeText(code.textContent.trimEnd());
        button.textContent = '已复制';
      } catch {
        const range = document.createRange();
        range.selectNodeContents(code);
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        button.textContent = '请手动复制';
      }
      setTimeout(() => { button.textContent = '复制'; }, 1800);
    };
  }
})();
