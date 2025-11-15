let totalBytes = 0;
let siteStats = {}; // { domain: bytes }
const EMISSIONS_FACTOR = 0.815; // grams CO2e per GB
const OVERHEAD_FACTOR = 1.2; // 20% extra for network overhead
const STORAGE_KEY = 'carbonStats';
const SAVE_INTERVAL = 10; // seconds
let lastSaveTime = 0;
let dailyStartTime = new Date().setHours(0, 0, 0, 0); // Midnight today

// Notification settings
let notificationsEnabled = true; // Default: on
const DATA_THRESHOLD_GB = 1.0; // Alert if >1 GB
const EMISSIONS_THRESHOLD_G = 1.0; // Alert if >1 g CO2e
let hasNotifiedData = false; // Prevent spam
let hasNotifiedEmissions = false;

console.log('Background script loaded - starting carbon monitor');

// Load stats on startup
chrome.runtime.onInstalled.addListener(() => {
  console.log('Extension installed - loading stats');
  loadStats();
  setupDailyReset();
  setupNotificationCheck();
  saveStats(); // Force initial save
  loadNotificationSettings();
});

chrome.runtime.onStartup.addListener(() => {
  console.log('Browser startup - loading stats');
  loadStats();
  setupDailyReset();
  setupNotificationCheck();
  loadNotificationSettings();
});

// Track outgoing requests (only if body exists)
chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    console.log('onBeforeRequest fired for:', details.url);
    if (details.requestBody && details.requestBody.raw && details.requestBody.raw.length > 0) {
      let requestSize = 0;
      for (let part of details.requestBody.raw) {
        if (part.bytes) requestSize += part.bytes.length;
      }
      if (requestSize > 0) {
        console.log('Added request bytes:', requestSize);
        addToTotal(requestSize, getDomain(details.url));
      }
    }
  },
  { urls: ['<all_urls>'] },
  ['requestBody']
);

// Track incoming responses
chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    console.log('onHeadersReceived fired for:', details.url);
    let responseSize = 0;
    for (let header of (details.responseHeaders || [])) {
      if (header.name.toLowerCase() === 'content-length') {
        responseSize = parseInt(header.value, 10) || 0;
        break;
      }
    }
    if (responseSize > 0) {
      console.log('Added response bytes:', responseSize, 'for domain:', getDomain(details.url));
      addToTotal(responseSize, getDomain(details.url));
    } else {
      // Fallback estimate for no content-length (rare, e.g., small responses): assume 1KB min if status 200
      if (details.statusCode === 200) {
        const fallbackSize = 1024; // 1KB estimate
        console.log('Fallback size added (no content-length):', fallbackSize);
        addToTotal(fallbackSize, getDomain(details.url));
      }
    }
  },
  { urls: ['<all_urls>'] },
  ['responseHeaders']
);

// Track completed (for logging only; size already captured above)
chrome.webRequest.onCompleted.addListener(
  (details) => {
    console.log('Request completed for:', details.url);
  },
  { urls: ['<all_urls>'] }
);

// Add to totals and schedule save
function addToTotal(bytes, domain) {
  if (bytes > 0) {
    totalBytes += bytes;
    if (domain) {
      siteStats[domain] = (siteStats[domain] || 0) + bytes;
    }
    console.log(`Total bytes now: ${totalBytes} | Site: ${domain || 'unknown'} | Added: ${bytes}`);
    const now = Date.now();
    if (now - lastSaveTime > SAVE_INTERVAL * 1000) {
      console.log('Scheduling save...');
      saveStats();
      lastSaveTime = now;
    }
    updateBadge(); // Update badge after adding data
  }
}

// Get domain from URL
function getDomain(url) {
  try {
    return new URL(url).hostname;
  } catch (e) {
    console.warn('Invalid URL:', url);
    return null;
  }
}

// Update action badge (shows GB count)
function updateBadge() {
  const totalGB = (totalBytes * OVERHEAD_FACTOR) / (1024 * 1024 * 1024);
  const badgeText = totalGB >= 1 ? Math.floor(totalGB).toString() : '';
  chrome.action.setBadgeText({ text: badgeText });
  chrome.action.setBadgeBackgroundColor({ color: '#FF5722' }); // Red for >1 GB
}

// Send notification
function sendNotification(title, message, type = 'basic') {
  if (!notificationsEnabled) return;
  chrome.notifications.create({
    type: type,
    iconUrl: '/icon.png', // Use default if no icon; fallback to Chrome's
    title: title,
    message: message,
    priority: 2 // High visibility
  }, () => {
    if (chrome.runtime.lastError) {
      console.error('Notification failed:', chrome.runtime.lastError);
    } else {
      console.log('Notification sent:', title);
    }
  });
}

// Check thresholds and notify
function checkThresholds() {
  const totalGB = (totalBytes * OVERHEAD_FACTOR) / (1024 * 1024 * 1024);
  const emissions = totalGB * EMISSIONS_FACTOR;

  // Data threshold
  if (totalGB >= DATA_THRESHOLD_GB && !hasNotifiedData) {
    sendNotification(
      '🌿 High Data Usage Alert!',
      `You've used ${totalGB.toFixed(2)} GB today. Close unused tabs to reduce your carbon footprint!`
    );
    hasNotifiedData = true;
  }

  // Emissions threshold
  if (emissions >= EMISSIONS_THRESHOLD_G && !hasNotifiedEmissions) {
    sendNotification(
      '🌿 Carbon Emission Warning!',
      `Estimated ${emissions.toFixed(2)} g CO2e today. Switch to lighter sites for lower emissions.`
    );
    hasNotifiedEmissions = true;
  }

  updateBadge(); // Always update badge
}

// Setup notification check alarm (every 1 minute)
function setupNotificationCheck() {
  chrome.alarms.create('checkThresholds', { delayInMinutes: 1, periodInMinutes: 1 });
  console.log('Notification check alarm set');
}

// Save stats
function saveStats() {
  const stats = {
    totalBytes,
    siteStats,
    dailyStartTime: new Date(dailyStartTime).toISOString(),
    lastUpdated: Date.now(),
    hasNotifiedData,
    hasNotifiedEmissions
  };
  console.log('Saving stats:', stats);
  chrome.storage.local.set({ [STORAGE_KEY]: stats }, () => {
    if (chrome.runtime.lastError) {
      console.error('Save failed:', chrome.runtime.lastError);
    } else {
      console.log('Stats saved successfully');
    }
  });
}

// Load stats
function loadStats() {
  console.log('Loading stats from storage...');
  chrome.storage.local.get([STORAGE_KEY], (result) => {
    console.log('Storage result:', result);
    if (result[STORAGE_KEY]) {
      totalBytes = result[STORAGE_KEY].totalBytes || 0;
      siteStats = result[STORAGE_KEY].siteStats || {};
      hasNotifiedData = result[STORAGE_KEY].hasNotifiedData || false;
      hasNotifiedEmissions = result[STORAGE_KEY].hasNotifiedEmissions || false;
      const storedStart = new Date(result[STORAGE_KEY].dailyStartTime);
      const todayStart = new Date().setHours(0, 0, 0, 0);
      if (storedStart.getTime() < todayStart) {
        console.log('New day - resetting stats');
        totalBytes = 0;
        siteStats = {};
        hasNotifiedData = false;
        hasNotifiedEmissions = false;
        dailyStartTime = todayStart;
        saveStats();
      } else {
        dailyStartTime = storedStart.getTime();
        console.log(`Loaded totalBytes: ${totalBytes}`);
      }
      updateBadge();
    } else {
      console.log('No prior stats - starting fresh');
    }
  });
}

// Load notification settings
function loadNotificationSettings() {
  chrome.storage.local.get(['notificationsEnabled'], (result) => {
    notificationsEnabled = result.notificationsEnabled !== false; // Default true
    console.log('Notifications enabled:', notificationsEnabled);
  });
}

// Setup daily reset alarm
function setupDailyReset() {
  const now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0).getTime();
  const delay = (midnight - now.getTime()) / 1000 / 60;
  chrome.alarms.create('dailyReset', { delayInMinutes: delay, periodInMinutes: 1440 });
  console.log('Daily reset alarm set');
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'dailyReset') {
    console.log('Daily reset triggered');
    totalBytes = 0;
    siteStats = {};
    hasNotifiedData = false;
    hasNotifiedEmissions = false;
    dailyStartTime = new Date().setHours(0, 0, 0, 0);
    saveStats();
    updateBadge();
    checkThresholds(); // Reset checks
  } else if (alarm.name === 'periodicSave') {
    saveStats();
  } else if (alarm.name === 'checkThresholds') {
    checkThresholds();
  }
});

// Periodic save alarm
setTimeout(() => {
  chrome.alarms.create('periodicSave', { delayInMinutes: SAVE_INTERVAL / 60, periodInMinutes: SAVE_INTERVAL / 60 });
  console.log('Periodic save alarm created');
}, 1000); // Delay to ensure startup

// Messages from popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('Message received:', request.action);
  if (request.action === 'getStats') {
    const totalGB = (totalBytes * OVERHEAD_FACTOR) / (1024 * 1024 * 1024);
    const emissions = totalGB * EMISSIONS_FACTOR;
    const totalMB = (totalBytes * OVERHEAD_FACTOR) / (1024 * 1024);
    const topSites = Object.entries(siteStats)
      .sort(([,a], [,b]) => b - a)
      .slice(0, 3)
      .map(([domain, bytes]) => ({ domain, gb: (bytes * OVERHEAD_FACTOR) / (1024 * 1024 * 1024) }));
    const response = { 
      totalBytes, 
      totalGB: totalGB.toFixed(2), 
      totalMB: totalMB.toFixed(2),
      emissions: emissions.toFixed(2), 
      topSites,
      dailyStart: new Date(dailyStartTime).toLocaleDateString(),
      notificationsEnabled
    };
    console.log('Sending stats to popup:', response);
    sendResponse(response);
  } else if (request.action === 'resetStats') {
    console.log('Reset requested');
    totalBytes = 0;
    siteStats = {};
    hasNotifiedData = false;
    hasNotifiedEmissions = false;
    dailyStartTime = new Date().setHours(0, 0, 0, 0);
    saveStats();
    updateBadge();
    sendResponse({ success: true });
  } else if (request.action === 'toggleNotifications') {
    notificationsEnabled = !notificationsEnabled;
    chrome.storage.local.set({ notificationsEnabled });
    console.log('Notifications toggled to:', notificationsEnabled);
    sendResponse({ enabled: notificationsEnabled });
  }
  return true; // Keep message channel open for async
});

// Save on suspend
chrome.runtime.onSuspend.addListener(() => {
  console.log('Service worker suspending - saving');
  saveStats();
});
