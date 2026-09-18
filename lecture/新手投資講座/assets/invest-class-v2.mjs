const root = document.documentElement;
const body = document.body;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const themeKey = 'invest-public-theme-v2';

const themeToggle = document.querySelector('[data-theme-toggle]');
const themeColor = document.querySelector('meta[name="theme-color"]');

function setTheme(theme, persist = false) {
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  themeColor?.setAttribute('content', theme === 'dark' ? '#111923' : '#f2f0e9');
  if (themeToggle) {
    const dark = theme === 'dark';
    themeToggle.setAttribute('aria-pressed', String(dark));
    themeToggle.setAttribute('aria-label', dark ? '目前為深色底，切換成淺色底' : '目前為淺色底，切換成深色底');
    themeToggle.textContent = dark ? '淺色底' : '深色底';
  }
  if (persist) {
    try { localStorage.setItem(themeKey, theme); } catch {}
  }
}

setTheme(root.dataset.theme === 'dark' ? 'dark' : 'light');
themeToggle?.addEventListener('click', () => {
  setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark', true);
});

matchMedia('(prefers-color-scheme: dark)').addEventListener('change', event => {
  let saved = null;
  try { saved = localStorage.getItem(themeKey); } catch {}
  if (saved !== 'light' && saved !== 'dark') setTheme(event.matches ? 'dark' : 'light');
});

const menuToggle = document.querySelector('[data-menu-toggle]');
const siteNav = document.querySelector('[data-site-nav]');
const navMedia = matchMedia('(max-width: 860px)');

function setMenu(open, returnFocus = false) {
  const mobileOpen = navMedia.matches && open;
  siteNav?.classList.toggle('is-open', mobileOpen);
  if (siteNav) siteNav.inert = navMedia.matches && !mobileOpen;
  menuToggle?.setAttribute('aria-expanded', String(mobileOpen));
  menuToggle?.setAttribute('aria-label', mobileOpen ? '關閉網站選單' : '開啟網站選單');
  if (returnFocus) menuToggle?.focus();
}

setMenu(false);
menuToggle?.addEventListener('click', () => setMenu(!siteNav?.classList.contains('is-open')));
siteNav?.addEventListener('click', event => {
  if (event.target.closest('a')) setMenu(false);
});
navMedia.addEventListener('change', () => setMenu(false));
addEventListener('keydown', event => {
  if (event.key === 'Escape' && siteNav?.classList.contains('is-open')) setMenu(false, true);
});

const progress = document.querySelector('[data-scroll-progress]');
let progressFrame = 0;

function updateProgress() {
  progressFrame = 0;
  const height = document.documentElement.scrollHeight - innerHeight;
  const ratio = height > 0 ? Math.min(1, Math.max(0, scrollY / height)) : 0;
  if (progress) progress.style.transform = `scaleX(${ratio})`;
}

addEventListener('scroll', () => {
  if (!progressFrame) progressFrame = requestAnimationFrame(updateProgress);
}, { passive: true });
updateProgress();

const stickySignup = document.querySelector('[data-sticky-signup]');
const heroSignup = document.querySelector('.hero-actions .btn-primary');

if (stickySignup && heroSignup) {
  function setStickySignup(visible) {
    body.classList.toggle('show-sticky-signup', visible);
    stickySignup.toggleAttribute('inert', !visible);
    stickySignup.setAttribute('aria-hidden', String(!visible));
  }

  setStickySignup(false);
  if ('IntersectionObserver' in window) {
    const signupObserver = new IntersectionObserver(entries => {
      const entry = entries[0];
      setStickySignup(!entry.isIntersecting && entry.boundingClientRect.top < 0);
    }, { threshold: 0 });
    signupObserver.observe(heroSignup);
  }
}

const revealItems = [...document.querySelectorAll('[data-reveal]')];
if (revealItems.length && !reduceMotion.matches && 'IntersectionObserver' in window) {
  body.classList.add('reveal-ready');
  const revealObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('is-visible');
      revealObserver.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px -7% 0px', threshold: 0.08 });
  revealItems.forEach(item => revealObserver.observe(item));
} else {
  revealItems.forEach(item => item.classList.add('is-visible'));
}

const decisionConsole = document.querySelector('[data-decision-console]');
if (decisionConsole) {
  if (reduceMotion.matches || !('IntersectionObserver' in window)) {
    decisionConsole.classList.add('is-running');
  } else {
    const consoleObserver = new IntersectionObserver(entries => {
      if (!entries[0]?.isIntersecting) return;
      decisionConsole.classList.add('is-running');
      consoleObserver.disconnect();
    }, { threshold: 0.35 });
    consoleObserver.observe(decisionConsole);
  }
}

document.querySelectorAll('[data-checkpoint-at]').forEach(status => {
  const checkpointAt = Date.parse(status.dataset.checkpointAt);
  if (!Number.isFinite(checkpointAt) || Date.now() < checkpointAt) return;
  status.textContent = '已到期，待人工核對';
  status.classList.add('is-due');
});

function createTabController({
  container,
  tabSelector,
  panelSelector,
  tabKey,
  panelKey,
  onActivate = () => {},
}) {
  const tabs = [...container.querySelectorAll(tabSelector)];
  const panels = [...container.querySelectorAll(panelSelector)];
  if (!tabs.length || tabs.length !== panels.length) return null;

  const panelByKey = new Map(panels.map(panel => [panelKey(panel), panel]));
  if (panelByKey.size !== panels.length || tabs.some(tab => !panelByKey.has(tabKey(tab)))) return null;

  let activeIndex = Math.max(0, tabs.findIndex(tab => tab.getAttribute('aria-selected') === 'true'));

  function activate(target, moveFocus = false, animate = true, userInitiated = false) {
    const nextIndex = typeof target === 'number' ? target : tabs.indexOf(target);
    if (nextIndex < 0 || nextIndex >= tabs.length) return;
    const previousIndex = activeIndex;
    activeIndex = nextIndex;
    const activeTab = tabs[activeIndex];
    const activeKey = tabKey(activeTab);
    const activePanel = panelByKey.get(activeKey);

    tabs.forEach((tab, index) => {
      const selected = index === activeIndex;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
    panels.forEach(panel => { panel.hidden = panel !== activePanel; });
    if (moveFocus) activeTab.focus();
    onActivate({ activeIndex, previousIndex, activeTab, activePanel, animate, userInitiated });
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', event => activate(index, false, true, event.isTrusted));
    tab.addEventListener('keydown', event => {
      let nextIndex = null;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (index + 1) % tabs.length;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (index - 1 + tabs.length) % tabs.length;
      if (event.key === 'Home') nextIndex = 0;
      if (event.key === 'End') nextIndex = tabs.length - 1;
      if (nextIndex === null) return;
      event.preventDefault();
      activate(nextIndex, true, true, event.isTrusted);
    });
  });

  activate(activeIndex, false, false);
  return {
    activate,
    get activeIndex() { return activeIndex; },
    panels,
    tabs,
  };
}

const dashboard = document.querySelector('[data-dashboard-demo]');
if (dashboard) {
  dashboard.classList.add('is-enhanced');
  const rows = [...dashboard.querySelectorAll('[data-holding-row]')];
  const drawer = dashboard.querySelector('[data-research-drawer]');
  const close = dashboard.querySelector('[data-drawer-close]');
  let drawerTrigger = null;

  function openDrawer(row, moveFocus = false) {
    drawerTrigger = row;
    rows.forEach(item => item.setAttribute('aria-pressed', String(item === row)));
    dashboard.classList.add('drawer-open');
    if (drawer) {
      drawer.inert = false;
      drawer.setAttribute('aria-hidden', 'false');
      if (innerWidth <= 640) drawer.scrollTo({ top: 0 });
    }
    if (moveFocus) close?.focus();
  }

  function closeDrawer(returnFocus = false) {
    rows.forEach(item => item.setAttribute('aria-pressed', 'false'));
    dashboard.classList.remove('drawer-open');
    if (drawer) {
      drawer.inert = true;
      drawer.setAttribute('aria-hidden', 'true');
    }
    if (returnFocus) drawerTrigger?.focus();
  }

  closeDrawer(false);
  rows.forEach(row => row.addEventListener('click', () => openDrawer(row, innerWidth <= 640)));
  close?.addEventListener('click', () => closeDrawer(true));
  addEventListener('keydown', event => {
    if (event.key === 'Escape' && dashboard.classList.contains('drawer-open')) closeDrawer(true);
  });

  createTabController({
    container: dashboard,
    tabSelector: '[data-note-tab]',
    panelSelector: '[data-note-panel]',
    tabKey: tab => tab.dataset.noteTab,
    panelKey: panel => panel.dataset.notePanel,
  });

  if (!reduceMotion.matches && 'IntersectionObserver' in window) {
    let played = false;
    const demoObserver = new IntersectionObserver(entries => {
      if (played || !entries[0]?.isIntersecting) return;
      played = true;
      setTimeout(() => openDrawer(rows[0]), 420);
      demoObserver.disconnect();
    }, { threshold: 0.45 });
    demoObserver.observe(dashboard);
  }
}

const liveBrowser = document.querySelector('[data-live-browser]');
if (liveBrowser) {
  const progressLabel = liveBrowser.querySelector('[data-case-count]');
  const stage = liveBrowser.querySelector('[data-live-stage]');
  const liveTabsCount = liveBrowser.querySelectorAll('[data-live-tab]').length;
  let panelAnimation = null;
  let markEntranceAnimation = null;
  let pointerState = null;

  const controller = createTabController({
    container: liveBrowser,
    tabSelector: '[data-live-tab]',
    panelSelector: '[data-live-panel]',
    tabKey: tab => tab.dataset.liveCase,
    panelKey: panel => panel.dataset.liveCase,
    onActivate({ activeIndex, previousIndex, activeTab, activePanel, animate, userInitiated }) {
      progressLabel.textContent = `${String(activeIndex + 1).padStart(2, '0')} / ${String(liveTabsCount).padStart(2, '0')}`;
      liveBrowser.style.setProperty('--case-progress', String((activeIndex + 1) / liveTabsCount));
      if (animate) {
        activeTab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const rail = activeTab.closest('[data-live-tablist]');
        if (rail) {
          const railRect = rail.getBoundingClientRect();
          const tabRect = activeTab.getBoundingClientRect();
          if (tabRect.left < railRect.left) rail.scrollLeft -= railRect.left - tabRect.left;
          if (tabRect.right > railRect.right) rail.scrollLeft += tabRect.right - railRect.right;
          if (userInitiated && matchMedia('(max-width: 860px)').matches) {
            const panelRect = activePanel.getBoundingClientRect();
            const obscuredBy = railRect.bottom + 8 - panelRect.top;
            if (obscuredBy > 0) scrollBy({ top: -obscuredBy, behavior: 'instant' });
          }
        }
      }
      panelAnimation?.cancel();
      panelAnimation = null;
      markEntranceAnimation?.cancel();
      markEntranceAnimation = null;
      if (!animate || reduceMotion.matches || typeof activePanel.animate !== 'function') return;
      const compactBrowser = matchMedia('(max-width: 860px)').matches;
      panelAnimation = activePanel.animate(compactBrowser ? [
        { opacity: .68, transform: 'translateY(6px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ] : [
        { opacity: .72, transform: 'translateY(8px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ], { duration: 170, easing: 'cubic-bezier(.2,.8,.2,1)' });
      panelAnimation.onfinish = () => {
        panelAnimation?.cancel();
        panelAnimation = null;
      };
      const mark = activePanel.querySelector('[data-case-mark]');
      if (compactBrowser && mark && typeof mark.animate === 'function') {
        markEntranceAnimation = mark.animate([
          { opacity: .4, clipPath: 'inset(0 100% 0 0)' },
          { opacity: 1, clipPath: 'inset(0 0 0 0)' },
        ], { duration: 340, easing: 'cubic-bezier(.2,.8,.2,1)' });
        markEntranceAnimation.onfinish = () => {
          markEntranceAnimation?.cancel();
          markEntranceAnimation = null;
        };
      }
    },
  });

  if (controller && stage) {
    liveBrowser.classList.add('is-enhanced');

    function resetPointer() {
      pointerState = null;
    }

    stage.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse' || event.button !== 0) return;
      if (event.target.closest('a,button,summary,details')) return;
      pointerState = { id: event.pointerId, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY };
      stage.setPointerCapture?.(event.pointerId);
    });
    stage.addEventListener('pointermove', event => {
      if (!pointerState || pointerState.id !== event.pointerId) return;
      pointerState.x = event.clientX;
      pointerState.y = event.clientY;
    });
    stage.addEventListener('pointerup', event => {
      if (!pointerState || pointerState.id !== event.pointerId) return;
      const { startX, startY, x, y } = pointerState;
      const deltaX = x - startX;
      const deltaY = y - startY;
      resetPointer();
      if (Math.abs(deltaX) < 48 || Math.abs(deltaX) <= Math.abs(deltaY) * 1.25) return;
      const direction = deltaX < 0 ? 1 : -1;
      controller.activate((controller.activeIndex + direction + controller.tabs.length) % controller.tabs.length, false, true, true);
    });
    stage.addEventListener('pointercancel', resetPointer);
    stage.addEventListener('lostpointercapture', resetPointer);

    const markAnimations = new WeakMap();
    liveBrowser.querySelectorAll('[data-case-replay]').forEach(button => {
      button.addEventListener('click', () => {
        if (reduceMotion.matches) return;
        const panel = button.closest('[data-live-panel]');
        const mark = panel?.querySelector('[data-case-mark]');
        if (!mark || typeof mark.animate !== 'function') return;
        markAnimations.get(mark)?.cancel();
        panel.classList.add('is-playing');
        const animation = mark.animate([
          { opacity: .42, transform: 'translateY(7px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ], { duration: 360, easing: 'cubic-bezier(.2,.8,.2,1)' });
        markAnimations.set(mark, animation);
        animation.onfinish = () => {
          panel.classList.remove('is-playing');
          animation.cancel();
          if (markAnimations.get(mark) === animation) markAnimations.delete(mark);
        };
        animation.oncancel = () => {
          panel.classList.remove('is-playing');
          if (markAnimations.get(mark) === animation) markAnimations.delete(mark);
        };
      });
    });
  }
}

document.addEventListener('click', event => {
  const link = event.target.closest('a[href]');
  if (!link || reduceMotion.matches) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (link.target === '_blank' || link.hasAttribute('download')) return;
  const url = new URL(link.href, location.href);
  if (url.origin !== location.origin || url.hash && url.pathname === location.pathname) return;
  if (!url.pathname.startsWith('/invest-class/')) return;
  event.preventDefault();
  body.classList.add('is-leaving');
  setTimeout(() => { location.href = url.href; }, 430);
});
