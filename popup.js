let refreshInterval;
const tips = [
  "Close unused tabs and use efficient sites to reduce your footprint!",
  "Opt for text-based pages over video-heavy ones when possible.",
  "Enable data saver modes in your browser for lower emissions."
];
let tipIndex = 0;

document.addEventListener('DOMContentLoaded', () => {
  console.log('Popup loaded');
  updateStats();
  refreshInterval = setInterval(updateStats, 5000); // Auto-refresh every 5s

  document.getElementById('reset').addEventListener('click', () => {
    if (confirm('Reset all stats? This starts a new tracking period.')) {
      chrome.runtime.sendMessage({ action: 'resetStats' }, (response) => {
        console.log('Reset response:', response);
        if (response && response.success) {
          updateStats();
        } else {
          alert('Reset failed—check console for errors.');
        }
      });
    }
  });

  // Rotate tips every 10s
  setInterval(() => {
    document.getElementById('tip').textContent = tips[tipIndex];
    tipIndex = (tipIndex + 1) % tips.length;
  }, 10000);
});

// Clear interval on popup close
window.addEventListener('beforeunload', () => {
  clearInterval(refreshInterval);
});

function updateStats() {
  console.log('Updating stats...');
  chrome.runtime.sendMessage({ action: 'getStats' }, (response) => {
    console.log('Popup received response:', response);
    if (response) {
      // Dynamic units: MB if <1 GB, else GB
      const totalGB = parseFloat(response.totalGB);
      let dataDisplay;
      if (totalGB < 1) {
        dataDisplay = response.totalMB + ' MB';
      } else {
        dataDisplay = totalGB.toFixed(2) + ' GB';
      }
      document.getElementById('data').textContent = dataDisplay;

      // Emissions: g or kg
      const emissionsVal = parseFloat(response.emissions);
      let emissionsDisplay = emissionsVal > 1000 ? (emissionsVal / 1000).toFixed(2) + ' kg' : emissionsVal.toFixed(2) + ' g';
      document.getElementById('co2').textContent = emissionsDisplay;

      document.getElementById('dailyStart').textContent = response.dailyStart;
      
      // Progress bar (100% at 10 GB/day)
      const progress = Math.min(totalGB / 10 * 100, 100);
      document.getElementById('progressBar').style.width = progress + '%';
      
      // Top sites (use MB for small values too)
      const sitesList = document.getElementById('sitesList');
      if (response.topSites && response.topSites.length > 0) {
        sitesList.innerHTML = response.topSites.map(site => {
          const siteGB = parseFloat(site.gb);
          const siteDisplay = siteGB < 1 ? (siteGB * 1024).toFixed(2) + ' MB' : siteGB.toFixed(2) + ' GB';
          return `<div class="site">${site.domain}: ${siteDisplay}</div>`;
        }).join('');
      } else {
        sitesList.innerHTML = '<div class="site">No data yet—start browsing!</div>';
      }
    } else {
      console.error('No response from background—check if service worker is running.');
      document.getElementById('data').textContent = 'Error: Check console';
    }
  });
}
