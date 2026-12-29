// The extension button opens the local Sparx Solver app page in Chrome's split
// view beside the homework tab (Chrome 155+). If the Split View API is not
// available, it opens the app in a normal tab next to the homework tab.
const APP_URL = "http://localhost:3000/";
const SOLVER_URL_START = "http://localhost:3000";

function isSolverTab(tab: any): boolean {
  return typeof tab?.url === "string" && tab.url.startsWith(SOLVER_URL_START);
}

function isHomeworkTab(tab: any): boolean {
  const url = typeof tab?.url === "string" ? tab.url : "";
  return /^https?:\/\/([^/]*\.)?sparx-learning\.com(\/|$)/i.test(url);
}

async function focusOrOpenSolver(existingSolver: any): Promise<void> {
  if (existingSolver) {
    await chrome.tabs.update(existingSolver.id, { active: true });
  } else {
    await chrome.tabs.create({ url: APP_URL, active: true });
  }
}

async function openSolver(tab: any): Promise<void> {
  const tabsApi = chrome.tabs as any;
  const active = tab || (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  const windowId = active?.windowId;
  if (windowId === undefined) {
    await chrome.tabs.create({ url: APP_URL });
    return;
  }

  const tabs = await chrome.tabs.query({ windowId });
  const homeworkTab = (active && isHomeworkTab(active) ? active : null)
    || tabs.find(entry => isHomeworkTab(entry) && !isSolverTab(entry))
    || null;
  const existingSolver = tabs.find(isSolverTab) || null;

  if (!homeworkTab) {
    await focusOrOpenSolver(existingSolver);
    return;
  }

  // Already in the same split view: just focus the solver side.
  if (
    existingSolver &&
    existingSolver.splitViewId !== undefined &&
    existingSolver.splitViewId !== -1 &&
    existingSolver.splitViewId === homeworkTab.splitViewId
  ) {
    await chrome.tabs.update(existingSolver.id, { active: true });
    return;
  }

  const canCreateSplit = typeof tabsApi.createSplit === "function";
  const canUnsplit = typeof tabsApi.unsplit === "function";

  try {
    if (canCreateSplit && !existingSolver) {
      // New tab created directly beside the homework tab in split view
      // (homework on the left, solver on the right).
      await tabsApi.create({ url: APP_URL, active: true, splitWithTabId: homeworkTab.id });
      return;
    }

    if (canCreateSplit && existingSolver) {
      // Split the existing solver tab with the homework tab.
      if (canUnsplit) {
        if (homeworkTab.splitViewId !== undefined && homeworkTab.splitViewId !== -1) {
          await tabsApi.unsplit(homeworkTab.splitViewId);
        }
        if (existingSolver.splitViewId !== undefined && existingSolver.splitViewId !== -1) {
          await tabsApi.unsplit(existingSolver.splitViewId);
        }
      }

      let fresh = await chrome.tabs.query({ windowId });
      let solver = fresh.find(entry => entry.id === existingSolver.id);
      let homework = fresh.find(entry => entry.id === homeworkTab.id);
      if (!solver || !homework) throw new Error("Tab moved before split.");

      // Tabs must be adjacent, with the homework tab on the left.
      if (solver.index !== homework.index + 1) {
        const moveTo = solver.index < homework.index ? homework.index : homework.index + 1;
        await chrome.tabs.move(solver.id, { index: moveTo });
        fresh = await chrome.tabs.query({ windowId });
        solver = fresh.find(entry => entry.id === existingSolver.id);
        homework = fresh.find(entry => entry.id === homeworkTab.id);
        if (!solver || !homework) throw new Error("Tab lost after move.");
      }

      await tabsApi.createSplit([homework.id, solver.id]);
      await chrome.tabs.update(solver.id, { active: true });
      return;
    }
  } catch (error) {
    console.warn("[Sparx Solver] Could not open split view, falling back to a tab:", error);
  }

  await focusOrOpenSolver(existingSolver);
}

chrome.action.onClicked.addListener(tab => {
  openSolver(tab).catch(error => console.warn("[Sparx Solver] Open failed:", error));
});
