(function (window) {
  'use strict';

  var PatchScreen = window.PatchScreen = window.PatchScreen || {};
  var Components = PatchScreen.Components = PatchScreen.Components || {};
  var Dom = PatchScreen.Dom || {};

  function esc(val) {
    if (typeof Dom.escapeHtml === 'function') {
      return Dom.escapeHtml(val);
    }
    return String(val === null || val === undefined ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatModAmount(amt) {
    var n = Number(amt);
    if (isNaN(n)) {
      return String(amt);
    }
    return (n > 0 ? '+' : '') + String(n);
  }

  function renderRowsHtml(routes) {
    var html = '';
    var i;
    var r;
    var amtNum;
    var pct;
    var fillStyle;
    var negCls;

    for (i = 0; i < routes.length; i++) {
      r = routes[i] || {};
      amtNum = Number(r.amt);
      if (isNaN(amtNum)) {
        amtNum = 0;
      }
      pct = Math.min(50, Math.abs(amtNum) / 2);
      if (amtNum >= 0) {
        fillStyle = 'left:50%;width:' + pct + '%;';
        negCls = '';
      } else {
        fillStyle = 'left:' + (50 - pct) + '%;width:' + pct + '%;';
        negCls = ' is-neg';
      }

      html += '<div class="sm-mm-row">';
      html += '<span class="sm-mm-route">' + esc(r.src || 'Src') + ' &rarr; ' + esc(r.dst || 'Dst') + '</span>';
      html += '<span class="sm-mm-meter">';
      html += '<span class="sm-mm-track"><span class="sm-mm-fill' + negCls + '" style="' + fillStyle + '"></span></span>';
      html += '<span class="sm-mm-amt">' + esc(formatModAmount(r.amt)) + '</span>';
      html += '</span>';
      html += '</div>';
    }
    return html;
  }

  function renderModMatrixHtml(modRoutes, opts) {
    var routes = Array.isArray(modRoutes) ? modRoutes : [];
    var o = opts || {};
    var variant = o.variant === 'compact' ? 'compact' : 'grid';
    var hideTitle = Boolean(o.hideTitle);
    var title = o.title ? String(o.title) : 'Mod Matrix';

    if (variant === 'compact') {
      var compactHtml = '<div class="sm-mm-compact" data-sm-mod-matrix="compact">';
      if (!hideTitle && o.title) {
        compactHtml += '<div class="sm-mm-head"><span class="sm-mm-title">' + esc(title) + '</span></div>';
      }
      if (routes.length === 0) {
        compactHtml += '<p class="sm-mm-empty">No modulation routes in this patch.</p>';
      } else {
        compactHtml += renderRowsHtml(routes);
      }
      compactHtml += '</div>';
      return compactHtml;
    }

    var html = '<section class="sm-mm-card" data-sm-mod-matrix="grid" aria-label="' + esc(title) + '">';
    if (!hideTitle) {
      html += '<div class="sm-mm-head">';
      html += '<span class="sm-mm-title">' + esc(title) + '</span>';
      html += '<span class="sm-mm-count">' + routes.length + ' active route' + (routes.length === 1 ? '' : 's') + '</span>';
      html += '</div>';
    }
    if (routes.length === 0) {
      html += '<p class="sm-mm-empty">No modulation routes in this patch.</p>';
    } else {
      html += '<div class="sm-mm-list">' + renderRowsHtml(routes) + '</div>';
    }
    html += '</section>';
    return html;
  }

  Components.renderModMatrixHtml = renderModMatrixHtml;
})(window);
