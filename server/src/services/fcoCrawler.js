import axios from 'axios';
import * as cheerio from 'cheerio';
import { chromium } from 'playwright';
import { vietnamDay } from './eventScanSync.js';

const OFFICIAL_ROOT = 'fconline.garena.vn';

const CATEGORY_PAGES = [
  'https://fconline.garena.vn/tin-tuc/su-kien/',
  'https://fconline.garena.vn/tin-tuc/su-kien/?paged=2',
  'https://fconline.garena.vn/tin-tuc/su-kien/?paged=3',
];

const EXCLUDED_HOSTS = [
  'dc.fconline.garena.vn',
  'hocvien.fconline.garena.vn',
  'hotrofconline.garena.vn',
  'ranking.fconline.garena.vn',
  'fconline.member.garena.vn',
  'resetpass.fconline.garena.vn',
  'coupon.fconline.garena.vn',
  'khoatk.fconline.garena.vn',
  'giaidau.fconline.garena.vn',
  'epl.fconline.garena.vn',
];

const UTILITY_PATH_PARTS = [
  '/tin-tuc/',
  '/category/',
  '/author/',
  '/wp-content/',
  '/wp-includes/',
  '/wp-json/',
  '/xmlrpc.php',
];

const REJECT_TITLE_PATTERNS = [
  'luat thi dau',
  'quy dinh',
  'quyen so huu',
  'cong bo',
  'hop tac',
  'chao don',
  'creator championship',
  'vietnam pro league',
  'fvpl',
  'giai dau',
  'tong ket',
  'thong bao',
  'huong dan tai',
];

const ACCEPT_PATTERNS = [
  'su kien',
  'nap',
  'tich luy',
  'bi lac',
  'thanh sieu pham',
  'vong quay',
  'so tay',
  'hang tuan',
  'khuyen mai',
  'monthly',
  'tcss',
  'sinh nhat',
  "the world's game",
  "world's game",
  'world\u2019s game',
  'worlds game',
  'qua',
];

const NO_DATES = { dateLabel: 'No public end date found', status: 'Unknown', sortDate: new Date('2099-12-31') };
const ATTEMPTS = 3;
const MAX_DAYS_AHEAD = 60;

class FCOCrawler {
  constructor() {
    this.unread = []; // list pages and articles that could not be read in the last scan
    this.problems = [];
    this.browser = null;
    this.retryDelayMs = 1000;
    this.httpClient = axios.create({
      timeout: 24000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
  }

  async getEvents(now = new Date()) {
    this.unread = [];
    this.problems = [];
    try {
      return await this.scan(vietnamDay(now));
    } finally {
      await this.closeBrowser();
    }
  }

  async scan(today) {
    const articleUrls = new Set();
    const launchDates = new Map();

    // Crawl category pages to get article URLs
    for (const page of CATEGORY_PAGES) {
      try {
        const html = await this.getString(page);
        const urls = this.getArticleUrlsFromCategory(html);
        if (!urls.length) this.unread.push(page);
        urls.forEach((url) => articleUrls.add(url));
      } catch (error) {
        console.error(`Error crawling ${page}:`, error.message);
        this.unread.push(page);
      }
    }

    const results = [];

    // Process each article
    for (const articleUrl of articleUrls) {
      try {
        const html = await this.getString(articleUrl);
        if (html === null) continue; // removed by Garena, although the list still links to it
        if (!html) {
          this.unread.push(articleUrl);
          continue;
        }

        const title = this.getPageTitle(html, articleUrl);
        const foundUrls = this.getOfficialUrlsFromText(html);
        const launchUrl = this.getPreferredLaunchUrl(articleUrl, foundUrls);
        const readable = this.toReadableText(html);

        if (!this.isLikelyUsableEvent(title, readable, launchUrl)) {
          continue;
        }

        const articleRanges = this.getDateRanges(this.getArticleTimingText(readable), today);
        if (!launchDates.has(launchUrl)) {
          launchDates.set(launchUrl, await this.getLaunchDateRanges(articleUrl, launchUrl, today));
        }
        const datesUnread = launchDates.get(launchUrl) === null;
        const launchRanges = launchDates.get(launchUrl) || [];
        const ranges = this.isSubdomain(launchUrl) && launchRanges.length > 0
          ? launchRanges
          : articleRanges;

        if (ranges.length === 0) {
          results.push({
            title,
            sourceUrl: articleUrl,
            launchUrl,
            ...NO_DATES,
            ...(datesUnread ? { datesUnread } : {}),
            isSubdomain: this.isSubdomain(launchUrl),
            isNewsPage: this.isNewsPage(launchUrl),
          });
          continue;
        }

        for (const range of ranges) {
          if (today < range.start || today > range.end) {
            continue;
          }

          results.push({
            title,
            sourceUrl: articleUrl,
            launchUrl,
            dateLabel: range.label,
            status: 'Active',
            startDate: range.start,
            endDate: range.end,
            sortDate: range.end,
            isSubdomain: this.isSubdomain(launchUrl),
            isNewsPage: this.isNewsPage(launchUrl),
          });
        }
      } catch (error) {
        console.error(`Error processing ${articleUrl}:`, error.message);
        this.unread.push(articleUrl);
      }
    }

    return this.deduplicate(results);
  }

  // Returns '' when the page could not be read, and null when it no longer exists.
  async getString(url) {
    if (!this.isOfficialUrl(url)) return '';
    for (let attempt = 1; ; attempt += 1) {
      try {
        const response = await this.httpClient.get(url);
        return response.data;
      } catch (error) {
        const final = error.response && error.response.status < 500;
        if (final || attempt >= ATTEMPTS) {
          console.warn(`Could not read ${url}: ${error.message}`);
          return [404, 410].includes(error.response?.status) ? null : '';
        }
        await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs * attempt));
      }
    }
  }

  getArticleUrlsFromCategory(html) {
    const urls = [];
    if (!html) return urls;

    const $ = cheerio.load(html);
    $('a.st-news__post').each((_, element) => {
      const href = $(element).attr('href');
      if (href && href.startsWith('https://fconline.garena.vn/') && !this.isExcludedUrl(href)) {
        urls.push(href.trim());
      }
    });

    return urls;
  }

  getOfficialUrlsFromText(text) {
    const urls = new Set();
    if (!text) return Array.from(urls);

    const pattern = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*fconline\.garena\.vn(?:\/[^\s"<>)]*)?/gi;
    const matches = text.matchAll(pattern);

    for (const match of matches) {
      const normalized = this.normalizeFcoUrl(match[0]);
      if (normalized) {
        urls.add(normalized);
      }
    }

    return Array.from(urls);
  }

  normalizeFcoUrl(value) {
    if (!value) return null;
    
    let clean = value.trim().replace(/["',)\]}\.;]+$/, '');
    // Articles link to the same event with http and https.
    clean = `https://${clean.replace(/^https?:\/\//i, '')}`;

    try {
      const url = new URL(clean);
      return this.isOfficialUrl(url.href) ? url.href : null;
    } catch {
      return null;
    }
  }

  getPreferredLaunchUrl(sourceUrl, foundUrls) {
    const preferred = foundUrls
      .filter((url) => this.isOfficialUrl(url))
      .filter((url) => !this.isExcludedUrl(url))
      .filter((url) => {
        try {
          const urlObj = new URL(url);
          return urlObj.hostname !== OFFICIAL_ROOT;
        } catch {
          return false;
        }
      })
      .sort((a, b) => a.length - b.length)[0];

    return preferred || sourceUrl;
  }

  isLikelyUsableEvent(title, readableText, launchUrl) {
    const titleOnly = this.removeDiacritics(title).toLowerCase();

    if (REJECT_TITLE_PATTERNS.some((pattern) => titleOnly.includes(pattern))) {
      return false;
    }

    if (ACCEPT_PATTERNS.some((pattern) => titleOnly.includes(pattern))) {
      return true;
    }

    try {
      const urlObj = new URL(launchUrl);
      return (
        urlObj.hostname.endsWith(`.${OFFICIAL_ROOT}`) &&
        urlObj.hostname !== OFFICIAL_ROOT &&
        !EXCLUDED_HOSTS.includes(urlObj.hostname.toLowerCase())
      );
    } catch {
      return false;
    }
  }

  // Returns null when the page could not be read, and [] when it was read but shows no dates.
  async getLaunchDateRanges(articleUrl, launchUrl, today) {
    if (!launchUrl || launchUrl === articleUrl || !this.isOfficialUrl(launchUrl)) {
      return [];
    }

    const html = await this.getString(launchUrl);
    if (!html) return null;

    const staticRanges = this.getDateRanges(this.getGuidanceModalText(html), today);
    if (staticRanges.length > 0) return this.getPreferredEventRanges(staticRanges);

    const renderedText = await this.getRenderedGuidanceText(launchUrl);
    if (renderedText === null) return null;
    return this.getPreferredEventRanges(this.getDateRanges(renderedText, today));
  }

  getPreferredEventRanges(ranges) {
    if (ranges.length <= 1) return ranges;

    return [ranges.toSorted((a, b) => {
      const durationA = new Date(a.end).getTime() - new Date(a.start).getTime();
      const durationB = new Date(b.end).getTime() - new Date(b.start).getTime();
      return durationB - durationA;
    })[0]];
  }

  // One browser per scan. A machine without a browser is reported once.
  openBrowser() {
    this.browser ??= chromium.launch({ headless: true }).catch((error) => {
      this.problems.push(`Could not open a browser: ${error.message.split('\n')[0]}`);
      return null;
    });
    return this.browser;
  }

  async closeBrowser() {
    const browser = await this.browser;
    this.browser = null;
    await browser?.close().catch(() => null);
  }

  // The text of an event page after its scripts ran; null when it could not be read.
  async getRenderedGuidanceText(url) {
    const browser = await this.openBrowser();
    if (!browser) return null;

    let page;
    try {
      page = await browser.newPage();
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });

      // The scripts of the page need up to six seconds before they show anything.
      const guidance = page.getByText(/Hướng dẫn|Thể lệ/i).first();
      await guidance.waitFor({ state: 'attached', timeout: 12000 }).catch(() => null);
      if (await guidance.count()) {
        await page.waitForTimeout(500);
        // A welcome popup may cover the button; the event then goes straight to it.
        await guidance.click({ timeout: 3000 }).catch(() => guidance.dispatchEvent('click').catch(() => null));
        await page.waitForTimeout(1500);
      }

      const text = await page.locator('body').innerText({ timeout: 5000 });
      if (!text.trim()) throw new Error('The page stayed empty');
      return text;
    } catch (error) {
      console.warn(`Could not open ${url}: ${error.message.split('\n')[0]}`);
      return null;
    } finally {
      await page?.close().catch(() => null);
    }
  }

  getDateRanges(text, today = vietnamDay()) {
    if (!text) return [];

    const normalized = this.removeArticleTrailingContent(this.removeDiacritics(text));
    const patterns = [
      /Bat dau\s*:?.{0,60}?(\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?).{0,120}?Ket thuc\s*:?.{0,60}?(\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?)/gi,
      /(?:Tu ngay|Tu|Dien ra tu|Thoi gian(?: dien ra)?\s*:?)\s*(?:\d{1,2}h\d{0,2}\s*ngay\s*)?(\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?)\s*(?:den|toi|[-\u2013\u2014])\s*(?:\d{1,2}h\d{0,2}\s*ngay\s*)?(\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?)/gi,
      /(\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?)\s*[-\u2013\u2014]\s*(\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?)/g,
    ];

    const seen = new Set();
    const ranges = [];

    for (const pattern of patterns) {
      const matches = normalized.matchAll(pattern);
      for (const match of matches) {
        const dates = this.resolveRange(match[1], match[2], today);
        if (!dates) continue;
        const [startDate, endDate] = dates;

        const key = `${startDate.toISOString().split('T')[0]}-${endDate.toISOString().split('T')[0]}`;
        if (!seen.has(key)) {
          seen.add(key);
          ranges.push({
            start: startDate,
            end: endDate,
            label: `${this.formatDate(startDate)} - ${this.formatDate(endDate)}`,
          });
        }
      }
    }

    return ranges;
  }

  // Dates are UTC midnight, so that every machine stores the same value.
  // A year that is not written follows from the other date. Without any year it is the latest one
  // that fits: an article never appears long before its event starts.
  resolveRange(rawStart, rawEnd, today) {
    const [start, end] = [rawStart, rawEnd].map((raw) => {
      const [day, month, year] = raw.split(/[./-]/).map(Number);
      return { day, month, year: year < 100 ? year + 2000 : year };
    });
    if ([start, end].some(({ day, month }) => day < 1 || day > 31 || month < 1 || month > 12)) return null;

    const at = ({ day, month }, year) => new Date(Date.UTC(year, month - 1, day));
    const crossesNewYear = at(end, 2000) < at(start, 2000) ? 1 : 0;
    let startYear = start.year || (end.year && end.year - crossesNewYear);
    if (!startYear) {
      const latestStart = today.getTime() + MAX_DAYS_AHEAD * 24 * 60 * 60 * 1000;
      startYear = today.getUTCFullYear() + 1;
      while (at(start, startYear) > latestStart) startYear -= 1;
    }
    let endYear = end.year || startYear + crossesNewYear;
    // A wrong year in the article, for example 25.12.2026 - 05.01.2026.
    if (at(end, endYear) < at(start, startYear)) endYear = startYear + crossesNewYear;
    return [at(start, startYear), at(end, endYear)];
  }

  removeArticleTrailingContent(text) {
    return text.split(/\bCAC TIN LIEN QUAN\b/i)[0];
  }

  getArticleTimingText(text) {
    const body = this.removeArticleTrailingContent(text);
    const normalized = this.removeDiacritics(body).toLowerCase();
    const headingMarkers = ['thoi gian dien ra', 'thoi gian', 'bat dau', 'ket thuc'];
    const fallbackMarkers = ['tu ngay', 'dien ra tu'];
    const headingIndexes = headingMarkers
      .map((marker) => normalized.indexOf(marker))
      .filter((index) => index !== -1);
    const fallbackIndexes = fallbackMarkers
      .map((marker) => normalized.indexOf(marker))
      .filter((index) => index !== -1);
    const indexes = headingIndexes.length ? headingIndexes : fallbackIndexes;
    const index = indexes.length ? Math.min(...indexes) : -1;
    return index === -1 ? body : body.slice(index);
  }

  getGuidanceModalText(html) {
    const $ = cheerio.load(html);
    const candidates = [];

    $('[class*="modal"], [class*="popup"], [role="dialog"]').each((_, element) => {
      const text = this.toReadableText($.html(element));
      const normalized = this.removeDiacritics(text);
      if (/\b(Huong dan|The le|Thoi gian|Dien ra tu)\b/i.test(normalized)) {
        candidates.push(text);
      }
    });

    return candidates.join(' ');
  }

  toReadableText(text) {
    if (!text) return '';

    let decoded = this.decodeHtml(text);
    decoded = decoded.replace(/\\u([0-9a-fA-F]{4})/g, (_, code) => String.fromCharCode(parseInt(code, 16)));
    decoded = decoded.replace(/<script[\s\S]*?<\/script>/gi, ' ');
    decoded = decoded.replace(/<style[\s\S]*?<\/style>/gi, ' ');
    decoded = decoded.replace(/<[^>]+>/g, ' ');
    decoded = decoded.replace(/\s+/g, ' ');
    return decoded;
  }

  decodeHtml(text) {
    const named = {
      '&amp;': '&',
      '&lt;': '<',
      '&gt;': '>',
      '&quot;': '"',
      '&apos;': "'",
      '&#39;': "'",
      '&nbsp;': ' ',
    };
    return text.replace(/&#x([0-9a-fA-F]+);|&#(\d+);|&[a-z]+;/gi, (match, hex, dec) => {
      if (hex) return String.fromCharCode(parseInt(hex, 16));
      if (dec) return String.fromCharCode(parseInt(dec, 10));
      return named[match] || match;
    });
  }

  getPageTitle(html, fallbackUrl) {
    const $ = cheerio.load(html);
    
    const ogTitle = $('meta[property="og:title"]').attr('content');
    if (ogTitle) return this.decodeHtml(ogTitle).trim();

    const title = $('title').text();
    if (title) return this.decodeHtml(title).trim();

    try {
      return new URL(fallbackUrl).hostname;
    } catch {
      return fallbackUrl;
    }
  }

  removeDiacritics(text) {
    if (!text) return '';
    
    // Handle Vietnamese đ/Đ
    text = text.replace(/đ/g, 'd').replace(/Đ/g, 'D');
    
    return text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .normalize('NFC');
  }

  isOfficialUrl(url) {
    try {
      const urlObj = new URL(url);
      return (
        (urlObj.protocol === 'http:' || urlObj.protocol === 'https:') &&
        (urlObj.hostname === OFFICIAL_ROOT || urlObj.hostname.endsWith(`.${OFFICIAL_ROOT}`))
      );
    } catch {
      return false;
    }
  }

  isExcludedUrl(url) {
    try {
      const urlObj = new URL(url);
      const host = urlObj.hostname.toLowerCase();
      const path = urlObj.pathname.toLowerCase();

      if (EXCLUDED_HOSTS.includes(host)) return true;
      if (/\.(png|jpg|jpeg|gif|webp|svg|ico|css|js|woff|woff2|ttf|map|mp4|mp3|pdf)$/i.test(path)) return true;
      if (UTILITY_PATH_PARTS.some((part) => path.includes(part))) return true;

      return false;
    } catch {
      return true;
    }
  }

  isSubdomain(url) {
    try {
      const urlObj = new URL(url);
      return urlObj.hostname.endsWith(`.${OFFICIAL_ROOT}`) && urlObj.hostname !== OFFICIAL_ROOT;
    } catch {
      return false;
    }
  }

  isNewsPage(url) {
    try {
      const urlObj = new URL(url);
      return urlObj.hostname === OFFICIAL_ROOT;
    } catch {
      return false;
    }
  }

  deduplicate(items) {
    const dedup = new Map();

    for (const item of items) {
      const key = item.launchUrl.replace(/\/$/, '');
      const existing = dedup.get(key);

      if (!existing) {
        dedup.set(key, item);
        continue;
      }

      if (item.status === 'Active' && existing.status !== 'Active') {
        dedup.set(key, item);
      } else if (item.status === existing.status && new Date(item.sortDate) < new Date(existing.sortDate)) {
        dedup.set(key, item);
      }
    }

    return Array.from(dedup.values()).sort((a, b) => {
      if (a.status !== b.status) {
        return a.status === 'Active' ? -1 : 1;
      }
      return new Date(a.sortDate) - new Date(b.sortDate);
    });
  }

  formatDate(date) {
    const [year, month, day] = date.toISOString().slice(0, 10).split('-');
    return `${day}.${month}.${year}`;
  }
}

export default FCOCrawler;