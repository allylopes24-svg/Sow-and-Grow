/* =========================================================
   Sow and Grow — Game Logic (Vanilla JavaScript)
   ========================================================= */

"use strict";

/* ---------------------------------------------------------
   1. Game Configuration & Editable Data Structures
   --------------------------------------------------------- */

const CONFIG = {
  STORAGE_KEY: "sow_and_grow_save_v1",
  DEFAULT_TIMER_MINUTES: 25,
  MIN_TIMER_MINUTES: 1,
  MAX_TIMER_MINUTES: 180,
  PLOT_COUNT: 6,
  TICK_INTERVAL_MS: 250,
  TOAST_DURATION_MS: 3000,
};

/**
 * Plant definitions.
 * growthDurationMinutes: study time required to reach 100% growth.
 * harvestQuantity: number of ingredients produced per harvest.
 */
const PLANTS = {
  carrot: {
    id: "carrot",
    name: "Carrot",
    emoji: "🥕",
    growthDurationMinutes: 10,
    harvestQuantity: 2,
  },
  tomato: {
    id: "tomato",
    name: "Tomato",
    emoji: "🍅",
    growthDurationMinutes: 15,
    harvestQuantity: 3,
  },
  potato: {
    id: "potato",
    name: "Potato",
    emoji: "🥔",
    growthDurationMinutes: 12,
    harvestQuantity: 3,
  },
  strawberry: {
    id: "strawberry",
    name: "Strawberry",
    emoji: "🍓",
    growthDurationMinutes: 20,
    harvestQuantity: 4,
  },
  wheat: {
    id: "wheat",
    name: "Wheat",
    emoji: "🌾",
    growthDurationMinutes: 8,
    harvestQuantity: 4,
  },
};

/**
 * Starter seeds given to a new player.
 */
const INITIAL_SEEDS = {
  carrot: 3,
  tomato: 2,
  potato: 2,
  strawberry: 1,
  wheat: 3,
};

/**
 * Recipe definitions.
 * ingredients: map of plantId -> quantity deducted from Pantry.
 * seedRewards: map of plantId -> quantity added to Seed Inventory.
 */
const RECIPES = [
  {
    id: "carrot_soup",
    name: "Carrot Soup",
    emoji: "🥣",
    ingredients: { carrot: 2 },
    seedRewards: { carrot: 2, tomato: 1 },
  },
  {
    id: "tomato_salad",
    name: "Tomato Salad",
    emoji: "🥗",
    ingredients: { tomato: 2, carrot: 1 },
    seedRewards: { tomato: 2, strawberry: 1 },
  },
  {
    id: "strawberry_jam",
    name: "Strawberry Jam",
    emoji: "🫙",
    ingredients: { strawberry: 3 },
    seedRewards: { strawberry: 2, wheat: 1 },
  },
  {
    id: "potato_fries",
    name: "Potato Fries",
    emoji: "🍟",
    ingredients: { potato: 2 },
    seedRewards: { potato: 2, carrot: 1 },
  },
  {
    id: "bread",
    name: "Bread",
    emoji: "🍞",
    ingredients: { wheat: 3 },
    seedRewards: { wheat: 2, potato: 1 },
  },
];

const PLANT_IDS = Object.keys(PLANTS);

/* ---------------------------------------------------------
   2. State Management & localStorage Persistence
   --------------------------------------------------------- */

function createZeroInventory() {
  const map = {};
  PLANT_IDS.forEach((id) => {
    map[id] = 0;
  });
  return map;
}

function createDefaultState() {
  const defaultDurationMs = CONFIG.DEFAULT_TIMER_MINUTES * 60 * 1000;
  return {
    activeTab: "garden",
    selectedSeedId: "carrot",
    timer: {
      durationMs: defaultDurationMs,
      remainingMs: defaultDurationMs,
      isRunning: false,
      lastTickAt: null,
      completedSessions: 0,
    },
    plots: Array.from({ length: CONFIG.PLOT_COUNT }, () => null),
    basket: createZeroInventory(),
    pantry: createZeroInventory(),
    seeds: { ...INITIAL_SEEDS },
    cookbook: {},
  };
}

function sanitizeCount(value, fallback = 0) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.floor(num);
}

function sanitizeInventory(source, fallbackMap) {
  const result = createZeroInventory();
  PLANT_IDS.forEach((id) => {
    if (source && typeof source === "object" && id in source) {
      result[id] = sanitizeCount(source[id], 0);
    } else if (fallbackMap && id in fallbackMap) {
      result[id] = fallbackMap[id];
    }
  });
  return result;
}

function sanitizeState(raw) {
  const defaults = createDefaultState();
  if (!raw || typeof raw !== "object") return defaults;

  const validTabs = ["garden", "timer", "basket", "pantry", "kitchen"];
  const activeTab = validTabs.includes(raw.activeTab) ? raw.activeTab : "garden";
  const selectedSeedId = raw.selectedSeedId in PLANTS ? raw.selectedSeedId : "carrot";

  // Timer
  const rawTimer = raw.timer && typeof raw.timer === "object" ? raw.timer : {};
  const minMs = CONFIG.MIN_TIMER_MINUTES * 60 * 1000;
  const maxMs = CONFIG.MAX_TIMER_MINUTES * 60 * 1000;
  const rawDuration = Number(rawTimer.durationMs);
  const durationMs =
    Number.isFinite(rawDuration) && rawDuration >= minMs && rawDuration <= maxMs
      ? Math.round(rawDuration)
      : defaults.timer.durationMs;

  const rawRemaining = Number(rawTimer.remainingMs);
  const remainingMs =
    Number.isFinite(rawRemaining) && rawRemaining >= 0
      ? Math.min(rawRemaining, durationMs)
      : durationMs;

  const isRunning = Boolean(rawTimer.isRunning) && remainingMs > 0;
  const rawLastTick = Number(rawTimer.lastTickAt);
  const lastTickAt = isRunning && Number.isFinite(rawLastTick) ? rawLastTick : null;

  // Plots
  const plots = Array.from({ length: CONFIG.PLOT_COUNT }, (_, idx) => {
    const plot = Array.isArray(raw.plots) ? raw.plots[idx] : null;
    if (!plot || typeof plot !== "object") return null;
    if (!(plot.plantId in PLANTS)) return null;
    const maxGrowthMs = getGrowthDurationMs(plot.plantId);
    const elapsedMs = Number(plot.elapsedMs);
    return {
      plantId: plot.plantId,
      elapsedMs: Number.isFinite(elapsedMs) ? Math.min(Math.max(elapsedMs, 0), maxGrowthMs) : 0,
    };
  });

  // Cookbook
  const cookbook = {};
  if (raw.cookbook && typeof raw.cookbook === "object") {
    RECIPES.forEach((recipe) => {
      const count = sanitizeCount(raw.cookbook[recipe.id], 0);
      if (count > 0) cookbook[recipe.id] = count;
    });
  }

  return {
    activeTab,
    selectedSeedId,
    timer: {
      durationMs,
      remainingMs,
      isRunning,
      lastTickAt,
      completedSessions: sanitizeCount(rawTimer.completedSessions, 0),
    },
    plots,
    basket: sanitizeInventory(raw.basket),
    pantry: sanitizeInventory(raw.pantry),
    seeds: sanitizeInventory(raw.seeds, INITIAL_SEEDS),
    cookbook,
  };
}

let state = loadState();
let tickIntervalId = null;
let currentScreen = "home"; // "home" | "seeds" | "game"
let seedSelectionQueue = createZeroInventory();
const FOCUS_MESSAGE = "Your seeds are growing !... its time to Focus ";

function loadState() {
  try {
    const raw = localStorage.getItem(CONFIG.STORAGE_KEY);
    if (!raw) return createDefaultState();
    return sanitizeState(JSON.parse(raw));
  } catch (err) {
    console.warn("Could not load saved game state. Starting fresh.", err);
    return createDefaultState();
  }
}

function saveState() {
  try {
    localStorage.setItem(CONFIG.STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn("Could not save game state to localStorage.", err);
  }
}

/* ---------------------------------------------------------
   3. Time Synchronization (Real Elapsed Time & Inactive Tabs)
   --------------------------------------------------------- */

function getGrowthDurationMs(plantId) {
  return PLANTS[plantId].growthDurationMinutes * 60 * 1000;
}

function isPlotReady(plot) {
  if (!plot) return false;
  return plot.elapsedMs >= getGrowthDurationMs(plot.plantId);
}

/**
 * Advances the countdown timer AND all planted crops strictly based on
 * real elapsed wall-clock time since `state.timer.lastTickAt`.
 *
 * Plants ONLY grow while `state.timer.isRunning` is true, and never grow
 * past the moment the timer reaches 00:00.
 *
 * Returns { updated: boolean, completed: boolean }.
 */
function syncElapsedTime(now = Date.now()) {
  const { timer } = state;
  if (!timer.isRunning) {
    return { updated: false, completed: false };
  }

  // Defensive guard if lastTickAt was somehow missing while running
  if (timer.lastTickAt === null) {
    timer.lastTickAt = now;
    return { updated: false, completed: false };
  }

  const rawDeltaMs = now - timer.lastTickAt;
  if (rawDeltaMs < 0) {
    // System clock moved backwards; reset baseline without altering progress
    timer.lastTickAt = now;
    return { updated: false, completed: false };
  }
  if (rawDeltaMs === 0) {
    return { updated: false, completed: false };
  }

  // Cap effective study time to whatever remained on the timer
  const effectiveMs = Math.min(rawDeltaMs, timer.remainingMs);

  // Advance timer
  timer.remainingMs = Math.max(0, timer.remainingMs - effectiveMs);
  timer.lastTickAt = now;

  // Advance planted crops by the exact same effective study time
  let newlyReadyCount = 0;
  state.plots.forEach((plot) => {
    if (!plot) return;
    const durationMs = getGrowthDurationMs(plot.plantId);
    const wasReady = plot.elapsedMs >= durationMs;
    if (!wasReady) {
      plot.elapsedMs = Math.min(durationMs, plot.elapsedMs + effectiveMs);
      if (plot.elapsedMs >= durationMs) {
        newlyReadyCount += 1;
      }
    }
  });

  if (newlyReadyCount > 0) {
    showToast(
      newlyReadyCount === 1
        ? "A crop is ready to harvest!"
        : `${newlyReadyCount} crops are ready to harvest!`,
      "success"
    );
  }

  let completed = false;
  if (timer.remainingMs <= 0) {
    timer.remainingMs = 0;
    timer.isRunning = false;
    timer.lastTickAt = null;
    timer.completedSessions += 1;
    completed = true;
    handleTimerComplete();
  }

  saveState();
  return { updated: true, completed };
}

function handleTimerComplete() {
  const readyCount = state.plots.filter(isPlotReady).length;
  const extraMsg =
    readyCount > 0
      ? ` You have ${readyCount} ${readyCount === 1 ? "crop" : "crops"} ready to harvest.`
      : "";
  showBanner(`Study session complete! Great work.${extraMsg}`);
  showToast("Study session complete!", "success");
  playGentleChime();
}

let lastRenderedTimerSecond = null;

function startTickLoop() {
  if (tickIntervalId !== null) return;
  tickIntervalId = window.setInterval(() => {
    if (!state.timer.isRunning) return;
    const { updated, completed } = syncElapsedTime();
    if (!updated) return;

    if (completed) {
      lastRenderedTimerSecond = null;
      renderAll();
      return;
    }

    const currentSecond = Math.ceil(state.timer.remainingMs / 1000);
    if (currentSecond !== lastRenderedTimerSecond) {
      lastRenderedTimerSecond = currentSecond;
      renderTimer();
      renderFocusBanner();
      updateGardenProgressInPlace();
      renderTimerCropsSummary();
      renderBadges();
    }
  }, CONFIG.TICK_INTERVAL_MS);
}

/* ---------------------------------------------------------
   4. Game Actions
   --------------------------------------------------------- */

function setActiveTab(tabName) {
  state.activeTab = tabName;
  saveState();
  renderActiveTab();
}

function startTimer() {
  syncElapsedTime();
  if (state.timer.isRunning) return;

  // If the previous session finished, reset to full duration before starting again
  if (state.timer.remainingMs <= 0) {
    state.timer.remainingMs = state.timer.durationMs;
  }

  hideBanner();
  state.timer.isRunning = true;
  state.timer.lastTickAt = Date.now();
  saveState();
  renderAll();
}

function pauseTimer() {
  if (!state.timer.isRunning) return;
  syncElapsedTime();
  state.timer.isRunning = false;
  state.timer.lastTickAt = null;
  saveState();
  renderAll();
}

function resetTimer() {
  state.timer.isRunning = false;
  state.timer.lastTickAt = null;
  state.timer.remainingMs = state.timer.durationMs;
  hideBanner();
  saveState();
  renderAll();
}

function setTimerDurationMinutes(minutes) {
  const parsed = Math.round(Number(minutes));
  if (!Number.isFinite(parsed) || parsed < CONFIG.MIN_TIMER_MINUTES || parsed > CONFIG.MAX_TIMER_MINUTES) {
    showToast(
      `Please enter a duration between ${CONFIG.MIN_TIMER_MINUTES} and ${CONFIG.MAX_TIMER_MINUTES} minutes.`,
      "error"
    );
    return;
  }

  const newDurationMs = parsed * 60 * 1000;
  state.timer.isRunning = false;
  state.timer.lastTickAt = null;
  state.timer.durationMs = newDurationMs;
  state.timer.remainingMs = newDurationMs;
  hideBanner();
  saveState();
  renderAll();
  showToast(`Timer set to ${parsed} ${parsed === 1 ? "minute" : "minutes"}.`);
}

function selectSeed(plantId) {
  if (!(plantId in PLANTS)) return;
  state.selectedSeedId = plantId;
  saveState();
  renderSeedPicker();
  renderGardenPlots();
}

function plantCrop(plotIndex) {
  if (plotIndex < 0 || plotIndex >= state.plots.length) return;
  if (state.plots[plotIndex] !== null) return;

  const plantId = state.selectedSeedId;
  if (!(plantId in PLANTS)) return;

  const seedCount = state.seeds[plantId] || 0;
  if (seedCount <= 0) {
    showToast(`No ${PLANTS[plantId].name} seeds left. Cook dishes to collect more!`, "error");
    return;
  }

  state.seeds[plantId] = seedCount - 1;
  state.plots[plotIndex] = {
    plantId,
    elapsedMs: 0,
  };

  saveState();
  renderAll();
  showToast(`Planted ${PLANTS[plantId].emoji} ${PLANTS[plantId].name} in Plot ${plotIndex + 1}.`);
}

function harvestCrop(plotIndex) {
  syncElapsedTime();
  if (plotIndex < 0 || plotIndex >= state.plots.length) return;

  const plot = state.plots[plotIndex];
  if (!plot) return;

  if (!isPlotReady(plot)) {
    showToast("This crop is not fully grown yet.", "error");
    return;
  }

  const plant = PLANTS[plot.plantId];
  state.basket[plant.id] = (state.basket[plant.id] || 0) + plant.harvestQuantity;
  state.plots[plotIndex] = null;

  saveState();
  renderAll();
  showToast(`Harvested ${plant.harvestQuantity}× ${plant.emoji} ${plant.name}! Added to Basket.`, "success");
}

function harvestAllReady() {
  syncElapsedTime();
  let harvestedPlots = 0;
  let totalItems = 0;

  state.plots.forEach((plot, index) => {
    if (!plot || !isPlotReady(plot)) return;
    const plant = PLANTS[plot.plantId];
    state.basket[plant.id] = (state.basket[plant.id] || 0) + plant.harvestQuantity;
    state.plots[index] = null;
    harvestedPlots += 1;
    totalItems += plant.harvestQuantity;
  });

  if (harvestedPlots === 0) return;

  saveState();
  renderAll();
  showToast(
    `Harvested ${harvestedPlots} ${harvestedPlots === 1 ? "plot" : "plots"} (${totalItems} items added to Basket)!`,
    "success"
  );
}

function transferItemToPantry(plantId) {
  if (!(plantId in PLANTS)) return;
  const qty = state.basket[plantId] || 0;
  if (qty <= 0) return;

  state.pantry[plantId] = (state.pantry[plantId] || 0) + qty;
  state.basket[plantId] = 0;

  saveState();
  renderAll();
  showToast(`Stored ${qty}× ${PLANTS[plantId].emoji} ${PLANTS[plantId].name} in Pantry.`);
}

function transferAllToPantry() {
  let totalMoved = 0;
  PLANT_IDS.forEach((id) => {
    const qty = state.basket[id] || 0;
    if (qty > 0) {
      state.pantry[id] = (state.pantry[id] || 0) + qty;
      state.basket[id] = 0;
      totalMoved += qty;
    }
  });

  if (totalMoved === 0) return;

  saveState();
  renderAll();
  showToast(`Moved ${totalMoved} ${totalMoved === 1 ? "item" : "items"} into Pantry!`, "success");
}

function canCookRecipe(recipe) {
  return Object.entries(recipe.ingredients).every(
    ([plantId, required]) => (state.pantry[plantId] || 0) >= required
  );
}

function cookRecipe(recipeId) {
  const recipe = RECIPES.find((r) => r.id === recipeId);
  if (!recipe) return;

  // Verify every required ingredient atomically before deducting anything
  if (!canCookRecipe(recipe)) {
    showToast(`Not enough ingredients for ${recipe.name}.`, "error");
    return;
  }

  // Deduct required ingredients from pantry
  Object.entries(recipe.ingredients).forEach(([plantId, required]) => {
    state.pantry[plantId] -= required;
  });

  // Record dish in cookbook
  state.cookbook[recipe.id] = (state.cookbook[recipe.id] || 0) + 1;

  // Award reward seeds
  const rewardParts = [];
  Object.entries(recipe.seedRewards).forEach(([plantId, qty]) => {
    state.seeds[plantId] = (state.seeds[plantId] || 0) + qty;
    rewardParts.push(`+${qty} ${PLANTS[plantId].name} ${PLANTS[plantId].emoji}`);
  });

  saveState();
  renderAll();
  showToast(`Cooked ${recipe.emoji} ${recipe.name}! Seeds earned: ${rewardParts.join(", ")}.`, "success");
}

function resetGame() {
  const confirmed = window.confirm(
    "Reset all Sow and Grow progress? This clears your garden, timer, basket, pantry, cookbook, and seeds."
  );
  if (!confirmed) return;

  state = createDefaultState();
  seedSelectionQueue = createZeroInventory();
  hideBanner();
  hideFocusPopup();
  saveState();
  renderAll();
  showScreen("home");
  showToast("Game progress reset.");
}

/* ---------------------------------------------------------
   5. Formatting Helpers
   --------------------------------------------------------- */

function formatTimeMs(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function getGrowthEmoji(plantId, percent) {
  if (percent >= 100) return PLANTS[plantId].emoji;
  if (percent >= 40) return "🌿";
  return "🌱";
}

function getTotalCount(inventory) {
  return PLANT_IDS.reduce((sum, id) => sum + (inventory[id] || 0), 0);
}

/* ---------------------------------------------------------
   6. UI Rendering
   --------------------------------------------------------- */

const dom = {};

function cacheDom() {
  dom.navTabs = Array.from(document.querySelectorAll(".nav-tab"));
  dom.tabPanels = Array.from(document.querySelectorAll(".tab-panel"));
  dom.screenHome = document.getElementById("screen-home");
  dom.btnSow = document.getElementById("btn-sow");
  dom.btnHomeContinue = document.getElementById("btn-home-continue");
  dom.screenSeeds = document.getElementById("screen-seeds");
  dom.seedScreenSubtitle = document.getElementById("seed-screen-subtitle");
  dom.seedSelectionPill = document.getElementById("seed-selection-pill");
  dom.seedPageList = document.getElementById("seed-page-list");
  dom.btnSeedsBack = document.getElementById("btn-seeds-back");
  dom.btnSeedsDone = document.getElementById("btn-seeds-done");
  dom.screenGame = document.getElementById("screen-game");
  dom.btnGoHome = document.getElementById("btn-go-home");
  dom.btnOpenSeedPage = document.getElementById("btn-open-seed-page");
  dom.focusBanner = document.getElementById("focus-banner");
  dom.focusBannerText = document.getElementById("focus-banner-text");
  dom.focusPopup = document.getElementById("focus-popup");
  dom.btnCloseFocusPopup = document.getElementById("btn-close-focus-popup");

  dom.badgeGardenReady = document.getElementById("badge-garden-ready");
  dom.badgeBasket = document.getElementById("badge-basket");
  dom.badgePantry = document.getElementById("badge-pantry");

  dom.banner = document.getElementById("timer-banner");
  dom.bannerText = document.getElementById("timer-banner-text");
  dom.btnDismissBanner = document.getElementById("btn-dismiss-banner");

  dom.gardenTimerSlot = document.getElementById("garden-timer-slot");
  dom.timerTabSlot = document.getElementById("timer-tab-slot");
  dom.timerCard = document.getElementById("timer-card");
  dom.timerDisplay = document.getElementById("timer-display");
  dom.timerStateLabel = document.getElementById("timer-state-label");
  dom.timerProgressFill = document.getElementById("timer-progress-fill");
  dom.btnTimerStart = document.getElementById("btn-timer-start");
  dom.btnTimerPause = document.getElementById("btn-timer-pause");
  dom.btnTimerReset = document.getElementById("btn-timer-reset");
  dom.timerMinutesInput = document.getElementById("timer-minutes-input");
  dom.btnApplyDuration = document.getElementById("btn-apply-duration");
  dom.presetChips = Array.from(document.querySelectorAll(".timer-presets .chip"));
  dom.timerSessionsPill = document.getElementById("timer-sessions-pill");
  dom.timerCropsSummary = document.getElementById("timer-crops-summary");

  dom.seedPicker = document.getElementById("seed-picker");
  dom.gardenGrid = document.getElementById("garden-grid");
  dom.btnHarvestAll = document.getElementById("btn-harvest-all");

  dom.basketSummary = document.getElementById("basket-summary");
  dom.basketList = document.getElementById("basket-list");
  dom.btnStoreAll = document.getElementById("btn-store-all");

  dom.pantrySummary = document.getElementById("pantry-summary");
  dom.pantryList = document.getElementById("pantry-list");

  dom.recipeList = document.getElementById("recipe-list");
  dom.cookbookCountPill = document.getElementById("cookbook-count-pill");
  dom.cookbookList = document.getElementById("cookbook-list");
  dom.seedInventoryList = document.getElementById("seed-inventory-list");

  dom.btnResetGame = document.getElementById("btn-reset-game");
  dom.toastContainer = document.getElementById("toast-container");
}

function getEmptyPlotCount() {
  return state.plots.filter((plot) => plot === null).length;
}

function getQueuedSeedCount() {
  return getTotalCount(seedSelectionQueue);
}

function hasAnyProgress() {
  return (
    state.plots.some(Boolean) ||
    getTotalCount(state.basket) > 0 ||
    getTotalCount(state.pantry) > 0 ||
    Object.keys(state.cookbook).length > 0 ||
    state.timer.completedSessions > 0 ||
    state.timer.isRunning
  );
}

function showScreen(screen) {
  currentScreen = screen;
  dom.screenHome.hidden = screen !== "home";
  dom.screenSeeds.hidden = screen !== "seeds";
  dom.screenGame.hidden = screen !== "game";

  if (screen === "home") {
    dom.btnHomeContinue.hidden = !hasAnyProgress();
  } else if (screen === "seeds") {
    renderSeedPage();
  }
}

function openSeedPage() {
  seedSelectionQueue = createZeroInventory();
  showScreen("seeds");
}

function addSeedToQueue(plantId) {
  if (!(plantId in PLANTS)) return;
  const available = state.seeds[plantId] || 0;
  const alreadySelected = seedSelectionQueue[plantId] || 0;
  const emptyPlots = getEmptyPlotCount();
  const totalSelected = getQueuedSeedCount();

  if (totalSelected >= emptyPlots) {
    showToast(`All ${emptyPlots} empty plot${emptyPlots === 1 ? "" : "s"} already filled. Click Done to start!`, "error");
    return;
  }
  if (alreadySelected >= available) {
    showToast(`No more ${PLANTS[plantId].name} seeds available.`, "error");
    return;
  }

  seedSelectionQueue[plantId] = alreadySelected + 1;
  renderSeedPage();
}

function removeSeedFromQueue(plantId) {
  if (!(plantId in PLANTS)) return;
  const current = seedSelectionQueue[plantId] || 0;
  if (current <= 0) return;
  seedSelectionQueue[plantId] = current - 1;
  renderSeedPage();
}

function confirmSeedSelection() {
  const totalSelected = getQueuedSeedCount();
  if (totalSelected === 0) {
    showToast("Select at least one seed to plant.", "error");
    return;
  }

  // Plant queued seeds into available empty plots
  let plantedCount = 0;
  PLANT_IDS.forEach((plantId) => {
    const qty = seedSelectionQueue[plantId] || 0;
    for (let i = 0; i < qty; i += 1) {
      const emptyIndex = state.plots.findIndex((plot) => plot === null);
      if (emptyIndex === -1) break;
      if ((state.seeds[plantId] || 0) <= 0) break;

      state.seeds[plantId] -= 1;
      state.plots[emptyIndex] = {
        plantId,
        elapsedMs: 0,
      };
      plantedCount += 1;
    }
  });

  if (plantedCount === 0) {
    showToast("No empty plots available to plant seeds.", "error");
    return;
  }

  seedSelectionQueue = createZeroInventory();
  state.activeTab = "garden";
  saveState();

  // Navigate to the garden, start the study timer, and show the focus popup message
  showScreen("game");
  startTimer();
  renderAll();
  showFocusPopup();
}

function showFocusPopup() {
  dom.focusPopup.hidden = false;
  showToast(FOCUS_MESSAGE, "success");
}

function hideFocusPopup() {
  dom.focusPopup.hidden = true;
}

function renderSeedPage() {
  const emptyPlots = getEmptyPlotCount();
  const totalSelected = getQueuedSeedCount();

  dom.seedSelectionPill.textContent = `Selected: ${totalSelected} / ${emptyPlots} plots`;
  dom.seedScreenSubtitle.textContent =
    emptyPlots > 0
      ? "Click the seeds you want to plant, then click Done to start growing and begin your focus timer."
      : "All garden plots are full! Open the Garden to harvest ready crops or wait for them to grow.";

  dom.btnSeedsDone.disabled = totalSelected === 0;

  dom.seedPageList.innerHTML = "";
  PLANT_IDS.forEach((id) => {
    const plant = PLANTS[id];
    const available = state.seeds[id] || 0;
    const selectedQty = seedSelectionQueue[id] || 0;
    const remaining = available - selectedQty;

    const row = document.createElement("div");
    row.className = "seed-row";
    if (selectedQty > 0) row.classList.add("is-selected");
    if (available === 0 || emptyPlots === 0) row.classList.add("out-of-stock");
    row.setAttribute("role", "button");
    row.tabIndex = available > 0 && emptyPlots > 0 ? 0 : -1;

    row.addEventListener("click", () => addSeedToQueue(id));
    row.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        addSeedToQueue(id);
      }
    });

    row.innerHTML = `
      <div class="seed-row-main">
        <span class="seed-row-emoji" aria-hidden="true">${plant.emoji}</span>
        <div>
          <div class="seed-row-name">${plant.name}</div>
          <div class="seed-row-meta">${plant.growthDurationMinutes}m growth · Yields ${plant.harvestQuantity} · Available: ${remaining}</div>
        </div>
      </div>
    `;

    const controls = document.createElement("div");
    controls.className = "seed-row-controls";

    if (selectedQty > 0) {
      const minusBtn = document.createElement("button");
      minusBtn.type = "button";
      minusBtn.className = "seed-minus-btn";
      minusBtn.textContent = "−";
      minusBtn.setAttribute("aria-label", `Remove one ${plant.name} seed`);
      minusBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        removeSeedFromQueue(id);
      });
      controls.appendChild(minusBtn);

      const badge = document.createElement("span");
      badge.className = "seed-row-badge";
      badge.textContent = `Selected: ${selectedQty}`;
      controls.appendChild(badge);
    } else if (available > 0 && emptyPlots > 0) {
      const hint = document.createElement("span");
      hint.className = "muted small-text";
      hint.textContent = "Click to add";
      controls.appendChild(hint);
    } else {
      const hint = document.createElement("span");
      hint.className = "muted small-text";
      hint.textContent = available === 0 ? "No seeds" : "Garden full";
      controls.appendChild(hint);
    }

    row.appendChild(controls);
    dom.seedPageList.appendChild(row);
  });
}

function renderFocusBanner() {
  const hasGrowingCrop = state.plots.some((plot) => plot && !isPlotReady(plot));
  dom.focusBannerText.textContent = FOCUS_MESSAGE;
  dom.focusBanner.hidden = !(state.timer.isRunning && hasGrowingCrop);
}

function renderActiveTab() {
  dom.navTabs.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === state.activeTab);
  });
  dom.tabPanels.forEach((panel) => {
    panel.classList.toggle("active", panel.id === `tab-${state.activeTab}`);
  });

  // Mount the single shared timer card into Garden (homepage) or Timer tab
  if (state.activeTab === "timer") {
    dom.timerTabSlot.appendChild(dom.timerCard);
  } else {
    dom.gardenTimerSlot.appendChild(dom.timerCard);
  }
}

function renderBadges() {
  const readyCount = state.plots.filter(isPlotReady).length;
  dom.badgeGardenReady.textContent = String(readyCount);
  dom.badgeGardenReady.hidden = readyCount === 0;

  const basketCount = getTotalCount(state.basket);
  dom.badgeBasket.textContent = String(basketCount);
  dom.badgeBasket.hidden = basketCount === 0;

  const pantryCount = getTotalCount(state.pantry);
  dom.badgePantry.textContent = String(pantryCount);
  dom.badgePantry.hidden = pantryCount === 0;
}

function renderTimer() {
  const { timer } = state;
  const formatted = formatTimeMs(timer.remainingMs);
  dom.timerDisplay.textContent = formatted;

  const elapsedMs = timer.durationMs - timer.remainingMs;
  const progressPct = timer.durationMs > 0 ? Math.min(100, (elapsedMs / timer.durationMs) * 100) : 0;
  dom.timerProgressFill.style.width = `${progressPct.toFixed(2)}%`;

  const isPausedMidSession = !timer.isRunning && timer.remainingMs > 0 && timer.remainingMs < timer.durationMs;
  const isFinished = !timer.isRunning && timer.remainingMs <= 0;

  dom.timerCard.classList.toggle("is-running", timer.isRunning);
  dom.timerCard.classList.toggle("is-paused", isPausedMidSession);
  dom.timerProgressFill.classList.toggle("is-ready", isFinished);

  if (timer.isRunning) {
    dom.timerStateLabel.textContent = "Studying — plants are growing";
    document.title = `(${formatted}) Sow and Grow`;
  } else if (isPausedMidSession) {
    dom.timerStateLabel.textContent = "Paused — plant growth is paused";
    document.title = "Sow and Grow (Paused)";
  } else if (isFinished) {
    dom.timerStateLabel.textContent = "Session finished — ready for the next session";
    document.title = "Sow and Grow (Done!)";
  } else {
    dom.timerStateLabel.textContent = "Ready to start";
    document.title = "Sow and Grow";
  }

  dom.btnTimerStart.disabled = timer.isRunning;
  dom.btnTimerStart.textContent = isPausedMidSession ? "Resume" : "Start";
  dom.btnTimerPause.disabled = !timer.isRunning;
  dom.btnTimerReset.disabled = timer.remainingMs === timer.durationMs && !timer.isRunning;

  const durationMinutes = Math.round(timer.durationMs / 60000);
  if (document.activeElement !== dom.timerMinutesInput) {
    dom.timerMinutesInput.value = String(durationMinutes);
  }
  dom.presetChips.forEach((chip) => {
    chip.classList.toggle("active", Number(chip.dataset.minutes) === durationMinutes);
  });

  dom.timerSessionsPill.textContent = `Completed sessions: ${timer.completedSessions}`;
}

function renderSeedPicker() {
  dom.seedPicker.innerHTML = "";
  PLANT_IDS.forEach((id) => {
    const plant = PLANTS[id];
    const count = state.seeds[id] || 0;
    const isSelected = state.selectedSeedId === id;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "seed-option";
    if (isSelected) btn.classList.add("selected");
    if (count === 0) btn.classList.add("out-of-stock");
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", String(isSelected));
    btn.addEventListener("click", () => selectSeed(id));

    btn.innerHTML = `
      <div class="seed-option-top">
        <span>${plant.emoji} ${plant.name}</span>
        <span>${count}</span>
      </div>
      <div class="seed-option-meta">${plant.growthDurationMinutes}m · Yields ${plant.harvestQuantity}</div>
    `;
    dom.seedPicker.appendChild(btn);
  });
}

function renderGardenPlots() {
  const readyCount = state.plots.filter(isPlotReady).length;
  dom.btnHarvestAll.hidden = readyCount < 2;

  const selectedPlant = PLANTS[state.selectedSeedId];
  const hasSelectedSeed = (state.seeds[state.selectedSeedId] || 0) > 0;

  dom.gardenGrid.innerHTML = "";
  state.plots.forEach((plot, index) => {
    const card = document.createElement("div");
    card.className = "plot-card";
    card.dataset.plotIndex = String(index);

    if (!plot) {
      card.classList.add("is-empty");
      card.innerHTML = `
        <span class="plot-status">Plot ${index + 1} · Empty</span>
        <div class="plot-emoji" aria-hidden="true">🟫</div>
        <div class="plot-meta">${
          hasSelectedSeed
            ? `Ready for ${selectedPlant.emoji} ${selectedPlant.name}`
            : `No ${selectedPlant.name} seeds left`
        }</div>
      `;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-primary btn-small";
      btn.textContent = hasSelectedSeed ? `Plant ${selectedPlant.name}` : "No Seeds";
      btn.disabled = !hasSelectedSeed;
      btn.addEventListener("click", () => plantCrop(index));
      card.appendChild(btn);
      dom.gardenGrid.appendChild(card);
      return;
    }

    const plant = PLANTS[plot.plantId];
    const durationMs = getGrowthDurationMs(plot.plantId);
    const pct = Math.min(100, (plot.elapsedMs / durationMs) * 100);
    const ready = pct >= 100;
    const remainingMs = Math.max(0, durationMs - plot.elapsedMs);

    if (ready) card.classList.add("is-ready");

    let statusClass = "paused";
    let statusText = "Paused";
    if (ready) {
      statusClass = "ready";
      statusText = "Ready!";
    } else if (state.timer.isRunning) {
      statusClass = "growing";
      statusText = "Growing";
    }

    card.innerHTML = `
      <span class="plot-status ${statusClass}">${statusText}</span>
      <div class="plot-emoji" aria-hidden="true">${getGrowthEmoji(plant.id, pct)}</div>
      <div>
        <div class="plot-title">${plant.name}</div>
        <div class="plot-meta">${
          ready ? `Yields ${plant.harvestQuantity}× ${plant.emoji}` : `${formatTimeMs(remainingMs)} left`
        }</div>
      </div>
      <div class="plot-progress">
        <div class="progress-track">
          <div class="progress-fill ${ready ? "is-ready" : ""}" style="width: ${pct.toFixed(1)}%;"></div>
        </div>
        <div class="plot-progress-labels">
          <span>${Math.floor(pct)}%</span>
          <span>${plant.growthDurationMinutes}m</span>
        </div>
      </div>
    `;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = ready ? "btn btn-ready btn-small" : "btn btn-secondary btn-small";
    btn.textContent = ready ? `Harvest (+${plant.harvestQuantity})` : "Growing...";
    btn.disabled = !ready;
    btn.addEventListener("click", () => harvestCrop(index));
    card.appendChild(btn);

    dom.gardenGrid.appendChild(card);
  });
}

/**
 * Updates growing plot visuals on timer ticks without destroying button nodes
 * (so clicks are never dropped), rebuilding only if a crop just hit 100%.
 */
function updateGardenProgressInPlace() {
  let needsFullRender = false;

  state.plots.forEach((plot, index) => {
    if (!plot) return;
    const card = dom.gardenGrid.querySelector(`[data-plot-index="${index}"]`);
    if (!card) {
      needsFullRender = true;
      return;
    }

    const durationMs = getGrowthDurationMs(plot.plantId);
    const pct = Math.min(100, (plot.elapsedMs / durationMs) * 100);
    const ready = pct >= 100;

    if (ready && !card.classList.contains("is-ready")) {
      needsFullRender = true;
      return;
    }

    if (ready) return;

    const remainingMs = Math.max(0, durationMs - plot.elapsedMs);
    const emojiEl = card.querySelector(".plot-emoji");
    const metaEl = card.querySelector(".plot-meta");
    const fillEl = card.querySelector(".progress-fill");
    const pctEl = card.querySelector(".plot-progress-labels span:first-child");

    if (emojiEl) emojiEl.textContent = getGrowthEmoji(plot.plantId, pct);
    if (metaEl) metaEl.textContent = `${formatTimeMs(remainingMs)} left`;
    if (fillEl) fillEl.style.width = `${pct.toFixed(1)}%`;
    if (pctEl) pctEl.textContent = `${Math.floor(pct)}%`;
  });

  if (needsFullRender) {
    renderGardenPlots();
  }
}

function renderTimerCropsSummary() {
  const planted = state.plots
    .map((plot, index) => (plot ? { plot, index } : null))
    .filter(Boolean);

  dom.timerCropsSummary.innerHTML = "";
  if (planted.length === 0) {
    dom.timerCropsSummary.innerHTML = `
      <div class="empty-state">No crops planted yet. Switch to the Garden tab to plant seeds.</div>
    `;
    return;
  }

  planted.forEach(({ plot, index }) => {
    const plant = PLANTS[plot.plantId];
    const durationMs = getGrowthDurationMs(plot.plantId);
    const pct = Math.min(100, (plot.elapsedMs / durationMs) * 100);
    const ready = pct >= 100;
    const remainingMs = Math.max(0, durationMs - plot.elapsedMs);

    const row = document.createElement("div");
    row.className = "summary-row";
    row.innerHTML = `
      <span class="item-emoji" aria-hidden="true">${getGrowthEmoji(plant.id, pct)}</span>
      <div class="summary-row-info">
        <div class="summary-row-top">
          <span>Plot ${index + 1}: ${plant.name}</span>
          <span class="muted">${ready ? "Ready to harvest!" : `${Math.floor(pct)}% · ${formatTimeMs(remainingMs)} left`}</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill ${ready ? "is-ready" : ""}" style="width: ${pct.toFixed(1)}%;"></div>
        </div>
      </div>
    `;
    dom.timerCropsSummary.appendChild(row);
  });
}

function renderBasket() {
  const items = PLANT_IDS.filter((id) => (state.basket[id] || 0) > 0);
  const totalQty = getTotalCount(state.basket);

  dom.btnStoreAll.disabled = totalQty === 0;
  dom.basketSummary.textContent =
    totalQty > 0
      ? `${totalQty} harvested ${totalQty === 1 ? "ingredient" : "ingredients"} waiting to be stored.`
      : "Your harvest basket is empty.";

  dom.basketList.innerHTML = "";
  if (items.length === 0) {
    dom.basketList.innerHTML = `
      <div class="empty-state">No harvested ingredients yet. Harvest grown crops in the Garden to fill your basket.</div>
    `;
    return;
  }

  items.forEach((id) => {
    const plant = PLANTS[id];
    const qty = state.basket[id];

    const card = document.createElement("div");
    card.className = "item-card";
    card.innerHTML = `
      <div class="item-emoji" aria-hidden="true">${plant.emoji}</div>
      <div class="item-name">${plant.name}</div>
      <div class="item-qty">Qty: ${qty}</div>
    `;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-secondary btn-small";
    btn.textContent = "Store in Pantry";
    btn.addEventListener("click", () => transferItemToPantry(id));
    card.appendChild(btn);

    dom.basketList.appendChild(card);
  });
}

function renderPantry() {
  const items = PLANT_IDS.filter((id) => (state.pantry[id] || 0) > 0);
  const totalQty = getTotalCount(state.pantry);

  dom.pantrySummary.textContent =
    totalQty > 0
      ? `${totalQty} total ${totalQty === 1 ? "ingredient" : "ingredients"} stored in your pantry.`
      : "Your pantry is empty.";

  dom.pantryList.innerHTML = "";
  if (items.length === 0) {
    dom.pantryList.innerHTML = `
      <div class="empty-state">Store harvested ingredients from your Basket to stock the Pantry.</div>
    `;
    return;
  }

  items.forEach((id) => {
    const plant = PLANTS[id];
    const qty = state.pantry[id];

    const card = document.createElement("div");
    card.className = "item-card";
    card.innerHTML = `
      <div class="item-emoji" aria-hidden="true">${plant.emoji}</div>
      <div class="item-name">${plant.name}</div>
      <div class="item-qty">Qty: ${qty}</div>
    `;
    dom.pantryList.appendChild(card);
  });
}

function renderKitchen() {
  // Recipes
  dom.recipeList.innerHTML = "";
  RECIPES.forEach((recipe) => {
    const cookable = canCookRecipe(recipe);
    const card = document.createElement("div");
    card.className = "recipe-card";

    const ingredientRows = Object.entries(recipe.ingredients)
      .map(([plantId, reqQty]) => {
        const plant = PLANTS[plantId];
        const haveQty = state.pantry[plantId] || 0;
        const ok = haveQty >= reqQty;
        return `
          <div class="ingredient-req ${ok ? "has-enough" : "missing"}">
            <span>${plant.emoji} ${plant.name}</span>
            <span>${haveQty} / ${reqQty}</span>
          </div>
        `;
      })
      .join("");

    const rewardChips = Object.entries(recipe.seedRewards)
      .map(([plantId, qty]) => {
        const plant = PLANTS[plantId];
        return `<span class="reward-chip">+${qty} ${plant.emoji} ${plant.name} seed</span>`;
      })
      .join("");

    const timesCooked = state.cookbook[recipe.id] || 0;

    card.innerHTML = `
      <div class="recipe-header">
        <span class="recipe-emoji" aria-hidden="true">${recipe.emoji}</span>
        <div>
          <div class="recipe-title">${recipe.name}</div>
          <div class="muted small-text">Cooked: ${timesCooked}</div>
        </div>
      </div>
      <div class="recipe-details">
        <div class="recipe-list-label">Ingredients needed</div>
        ${ingredientRows}
      </div>
      <div class="recipe-details">
        <div class="recipe-list-label">Seed rewards</div>
        <div class="reward-chips">${rewardChips}</div>
      </div>
    `;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = cookable ? "btn btn-primary" : "btn btn-secondary";
    btn.textContent = cookable ? "Cook Dish" : "Need More Ingredients";
    btn.disabled = !cookable;
    btn.addEventListener("click", () => cookRecipe(recipe.id));
    card.appendChild(btn);

    dom.recipeList.appendChild(card);
  });

  // Cookbook
  const discovered = RECIPES.filter((r) => (state.cookbook[r.id] || 0) > 0);
  dom.cookbookCountPill.textContent = `${discovered.length} / ${RECIPES.length} discovered`;
  dom.cookbookList.innerHTML = "";

  if (discovered.length === 0) {
    dom.cookbookList.innerHTML = `
      <div class="empty-state">No dishes cooked yet. Prepare your first recipe above!</div>
    `;
  } else {
    discovered.forEach((recipe) => {
      const card = document.createElement("div");
      card.className = "item-card";
      card.innerHTML = `
        <div class="item-emoji" aria-hidden="true">${recipe.emoji}</div>
        <div class="item-name">${recipe.name}</div>
        <div class="item-qty">Cooked ×${state.cookbook[recipe.id]}</div>
      `;
      dom.cookbookList.appendChild(card);
    });
  }

  // Seed Inventory
  dom.seedInventoryList.innerHTML = "";
  PLANT_IDS.forEach((id) => {
    const plant = PLANTS[id];
    const qty = state.seeds[id] || 0;
    const card = document.createElement("div");
    card.className = "item-card";
    card.innerHTML = `
      <div class="item-emoji" aria-hidden="true">${plant.emoji}</div>
      <div class="item-name">${plant.name} Seeds</div>
      <div class="item-qty">Qty: ${qty}</div>
    `;
    dom.seedInventoryList.appendChild(card);
  });
}

function renderAll() {
  renderActiveTab();
  renderBadges();
  renderTimer();
  renderFocusBanner();
  renderSeedPicker();
  renderGardenPlots();
  renderTimerCropsSummary();
  renderBasket();
  renderPantry();
  renderKitchen();
  if (currentScreen === "home") {
    dom.btnHomeContinue.hidden = !hasAnyProgress();
  } else if (currentScreen === "seeds") {
    renderSeedPage();
  }
}

/* ---------------------------------------------------------
   7. Notifications & Optional Gentle Chime
   --------------------------------------------------------- */

function showBanner(message) {
  dom.bannerText.textContent = message;
  dom.banner.hidden = false;
}

function hideBanner() {
  dom.banner.hidden = true;
}

function showToast(message, type = "info") {
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  dom.toastContainer.appendChild(toast);

  window.setTimeout(() => {
    toast.remove();
  }, CONFIG.TOAST_DURATION_MS);
}

function playGentleChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
    osc.frequency.exponentialRampToValueAtTime(659.25, ctx.currentTime + 0.15); // E5
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.6);
  } catch {
    // Audio playback may be blocked if no user gesture occurred; ignore safely.
  }
}

/* ---------------------------------------------------------
   8. Event Binding & Initialization
   --------------------------------------------------------- */

function bindEvents() {
  dom.btnSow.addEventListener("click", openSeedPage);
  dom.btnHomeContinue.addEventListener("click", () => {
    showScreen("game");
    renderAll();
  });
  dom.btnSeedsBack.addEventListener("click", () => showScreen("home"));
  dom.btnSeedsDone.addEventListener("click", confirmSeedSelection);
  dom.btnGoHome.addEventListener("click", () => showScreen("home"));
  dom.btnOpenSeedPage.addEventListener("click", openSeedPage);
  dom.btnCloseFocusPopup.addEventListener("click", hideFocusPopup);
  dom.focusPopup.addEventListener("click", (event) => {
    if (event.target === dom.focusPopup) hideFocusPopup();
  });

  dom.navTabs.forEach((btn) => {
    btn.addEventListener("click", () => setActiveTab(btn.dataset.tab));
  });

  dom.btnTimerStart.addEventListener("click", startTimer);
  dom.btnTimerPause.addEventListener("click", pauseTimer);
  dom.btnTimerReset.addEventListener("click", resetTimer);

  dom.btnApplyDuration.addEventListener("click", () => {
    setTimerDurationMinutes(dom.timerMinutesInput.value);
  });

  dom.timerMinutesInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      setTimerDurationMinutes(dom.timerMinutesInput.value);
    }
  });

  dom.presetChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      setTimerDurationMinutes(chip.dataset.minutes);
    });
  });

  dom.btnDismissBanner.addEventListener("click", hideBanner);
  dom.btnHarvestAll.addEventListener("click", harvestAllReady);
  dom.btnStoreAll.addEventListener("click", transferAllToPantry);
  dom.btnResetGame.addEventListener("click", resetGame);

  // Sync elapsed time immediately when returning to an inactive tab or window
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      const { updated } = syncElapsedTime();
      if (updated) renderAll();
    }
  });

  window.addEventListener("focus", () => {
    const { updated } = syncElapsedTime();
    if (updated) renderAll();
  });

  window.addEventListener("beforeunload", () => {
    if (state.timer.isRunning) {
      syncElapsedTime();
    } else {
      saveState();
    }
  });
}

function init() {
  cacheDom();
  bindEvents();

  // Catch up timer and plant growth if the player closed/refreshed during a running session
  syncElapsedTime();
  renderAll();
  showScreen("home");
  startTickLoop();
}

document.addEventListener("DOMContentLoaded", init);
