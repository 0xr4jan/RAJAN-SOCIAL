// ================= ADS IN THE ANDROID APP =================
// Ads exist only in the Android app: on the website this file does nothing.
// The page keeps an empty space free, and the app draws Google's ad on top of it
// (android-build/src/com/rajan/social/AdSpaces.java). No ad code runs inside this page.
// Ads stay out of chats, Shorts, stories, profiles and settings.

let rajanAdCount = 0;

// How tall an ad of this kind is at this width, or 0 while the app shows no ads.
function rajanAdHeight(kind, width) {
    return window.SocialAndroid?.adHeight?.(kind, Math.floor(width)) || 0;
}

function rajanAdSpace(kind) {
    if (rajanIsPremium()) return null;
    const width = Math.min(window.innerWidth, 600) - 24;
    const height = rajanAdHeight(kind, width);
    if (!height) return null;
    const space = element('div', 'Ad', 'ad-space');
    space.dataset.ad = kind;
    space.dataset.adId = ++rajanAdCount;
    space.style.height = height + 'px';
    return space;
}

// Puts an ad after the 3rd photo and then after every 8th, three at most.
// Each ad stays behind the same photo when the feed is drawn again.
// all is the whole feed, with the Shorts between the photos.
function rajanFeedAds() {
    const ads = [];
    return (cards, all = cards) => {
        for (let i = 0; i < 3; i++) {
            const at = 2 + i * 8;
            if (!ads[i]) {
                const space = cards.length > at && rajanAdSpace('native');
                if (!space) break;
                ads[i] = {space, after: cards[at]};
            } else if (!cards.includes(ads[i].after)) ads[i].after = cards[Math.min(at, cards.length - 1)];
        }
        const shown = ads.filter(ad => !ad.space.dataset.failed);
        return all.flatMap(card => [card, ...shown.filter(ad => ad.after === card).map(ad => ad.space)]);
    };
}

// The app calls this when Google has no ad to show.
function rajanAdFailed(id) {
    const space = document.querySelector('.ad-space[data-ad-id="' + Number(id) + '"]');
    if (!space) return;
    space.dataset.failed = '1';
    space.remove();
}

// True when a panel, a message or anything else lies over the part of the space on screen.
function rajanAdCovered(space, box, bottom) {
    const top = Math.max(box.top, 0), end = Math.min(box.bottom, bottom);
    if (end - top < 2) return false;
    return [0.02, 0.5, 0.98].some(y => [0.1, 0.5, 0.9].some(x =>
        document.elementFromPoint(box.left + box.width * x, top + (end - top) * y) !== space));
}

// Tells the app where the spaces are, in screen pixels from the top of the page.
let rajanAdsPlaced = '[]';
function placeRajanAds() {
    const bottom = document.querySelector('.bottom-nav')?.getBoundingClientRect().top ?? window.innerHeight;
    const scale = window.devicePixelRatio;
    const ads = [...document.querySelectorAll('.ad-space')].flatMap(space => {
        const box = space.getBoundingClientRect();
        // An ad is asked for only when the member comes near it.
        if (!space.dataset.near && box.top > window.innerHeight * 2.5) return [];
        space.dataset.near = '1';
        return [{
            id: Number(space.dataset.adId), kind: space.dataset.ad,
            x: Math.round((box.left + window.scrollX) * scale), y: Math.round((box.top + window.scrollY) * scale),
            width: Math.round(box.width * scale), height: Math.round(box.height * scale),
            bottom: Math.round(bottom * scale), covered: rajanAdCovered(space, box, bottom)
        }];
    });
    const placed = JSON.stringify(ads);
    if (placed === rajanAdsPlaced) return;
    rajanAdsPlaced = placed;
    window.SocialAndroid.placeAds(placed);
}

if (window.SocialAndroid?.placeAds) {
    let asked = false;
    const soon = () => {
        if (asked) return;
        asked = true;
        requestAnimationFrame(() => { asked = false; placeRajanAds(); });
    };
    window.addEventListener('scroll', soon, {passive: true});
    window.addEventListener('resize', soon);
    new ResizeObserver(soon).observe(document.body);
    new MutationObserver(soon).observe(document.body,
        {childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'open']});
}
