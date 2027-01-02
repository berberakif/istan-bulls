// "Where to eat" finder: suggests places from data/restaurants.csv near a hall or an area.
// Uses map, allGames, getVenueInfo and baseVenue from app.js, which calls initFood() once the games are loaded.

const FOOD_AREAS = [
    { id: 'area:fisekhane', name: 'Fişekhane', lat: 40.98336, lon: 28.90546 },
    { id: 'area:center', name: 'City centre (Karaköy, Taksim)', lat: 41.0300, lon: 28.9755 },
    { id: 'area:oldcity', name: 'Old City (Sultanahmet, Sirkeci)', lat: 41.0115, lon: 28.9720 },
    { id: 'area:besiktas', name: 'Beşiktaş centre', lat: 41.0430, lon: 29.0050 },
    { id: 'area:kadikoy', name: 'Kadıköy & Moda', lat: 40.9885, lon: 29.0260 },
    { id: 'area:bagdat', name: 'Bağdat Caddesi', lat: 40.9665, lon: 29.0660 }
];

// Who plays where; these halls come first in the list
const HALL_NOTES = {
    'Turkcell Basketbol Gelişim Merkezi': 'Development Center, Beşiktaş & Efes',
    'Ülker Spor ve Etkinlik Salonu': 'Fenerbahçe',
    'Fenerbahçe Metro Enerji Spor Salonu': 'Fenerbahçe women & Gelişim',
    'Beşiktaş Akatlar Spor Kompleksi': 'Beşiktaş women, Esenler Erokspor',
    'Sinan Erdem Spor Salonu': 'Galatasaray, Bahçeşehir'
};

// Marmaray stops from west to east (coordinates from OpenStreetMap)
const MARMARAY = [
    ['Halkalı', 41.01837, 28.76653], ['Mustafa Kemal', 41.00617, 28.77389], ['Küçükçekmece', 40.98854, 28.77296],
    ['Florya', 40.97290, 28.78761], ['Florya Akvaryum', 40.96782, 28.79699], ['Yeşilköy', 40.96265, 28.82487],
    ['Yeşilyurt', 40.96545, 28.83733], ['Ataköy', 40.98023, 28.85623], ['Bakırköy', 40.98036, 28.87243],
    ['Yenimahalle', 40.98172, 28.88104], ['Zeytinburnu-Fişekhane', 40.98586, 28.90546], ['Kazlıçeşme', 40.99267, 28.91689],
    ['Yenikapı', 41.00516, 28.95156], ['Sirkeci', 41.01361, 28.97714], ['Üsküdar', 41.02564, 29.01315],
    ['Ayrılık Çeşmesi', 41.00015, 29.03010], ['Söğütlüçeşme', 40.99065, 29.03791], ['Feneryolu', 40.97880, 29.04883],
    ['Göztepe', 40.97921, 29.06263], ['Erenköy', 40.97167, 29.07638], ['Suadiye', 40.96048, 29.08441],
    ['Bostancı', 40.95393, 29.09490]
].map(([name, lat, lon], index) => ({ name, lat, lon, index }));

const WALK_FROM_START_KM = 1.2;  // hall to its Marmaray stop
const WALK_TO_FOOD_KM = 1;       // Marmaray stop to the restaurant
const NEAR_KM = 3;
const WIDER_KM = 7;
const CARDS_PER_GROUP = 8;
const CLOSEST_FALLBACK = 6;     // shown when nothing is within the chosen distance

const BUDGETS = {
    1: { symbol: '₺', label: 'under ₺750' },
    2: { symbol: '₺₺', label: '₺750–1,500' },
    3: { symbol: '₺₺₺', label: '₺1,500–2,500' },
    4: { symbol: '₺₺₺₺', label: '₺2,500 and up' }
};

let restaurants = [];
let foodMarkers = [];
const foodFilters = { budget: new Set(), food: new Set(), culture: new Set() };
const expandedGroups = new Set();

// What each filter group looks at on a place
const FILTER_VALUES = {
    budget: place => [place.budget],
    food: place => place.foods,
    culture: place => [place.culture]
};

function escapeHtml(text) {
    const el = document.createElement('span');
    el.textContent = text || '';
    return el.innerHTML.replace(/"/g, '&quot;');
}

function distanceKm(a, b) {
    const rad = Math.PI / 180;
    const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 +
        Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
}

function nearestStop(point) {
    return MARMARAY
        .map(stop => ({ stop, km: distanceKm(point, stop) }))
        .reduce((best, s) => (s.km < best.km ? s : best));
}

async function initFood() {
    try {
        const response = await fetch('data/restaurants.csv');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        restaurants = Papa.parse(await response.text(), { header: true, skipEmptyLines: true }).data.map(r => {
            const place = { ...r, lat: parseFloat(r.lat), lon: parseFloat(r.lon), foods: r.food.split(';'), isMilor: r.milor === 'yes' };
            return { ...place, station: nearestStop(place) };
        });
    } catch (error) {
        console.error('Error loading restaurants:', error);
        document.getElementById('food-results').innerHTML = '<p class="no-results">Error loading restaurants</p>';
        return;
    }

    fillOriginSelect();
    fillChips('budget', Object.entries(BUDGETS).map(([value, b]) => [value, `${b.symbol} ${b.label}`]));
    fillChips('food', uniqueByCount(restaurants.flatMap(r => r.foods)).map(v => [v, v]));
    fillChips('culture', uniqueByCount(restaurants.map(r => r.culture)).map(v => [v, v]));
    setupFoodEvents();
    renderFood();
}

function uniqueByCount(values) {
    const counts = {};
    values.forEach(v => { counts[v] = (counts[v] || 0) + 1; });
    return Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
}

// Halls come from the games data, so a new hall shows up here without extra work
function fillOriginSelect() {
    const halls = [...new Set(allGames.map(g => baseVenue(g.venue)))].filter(name => name && getVenueInfo(name));
    const known = Object.keys(HALL_NOTES);
    const rank = name => (known.includes(name) ? known.indexOf(name) : known.length);
    halls.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'tr'));

    const option = (value, label) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`;
    document.getElementById('food-origin').innerHTML = `
        <optgroup label="Near a hall">${halls.map(h => option(`hall:${h}`, HALL_NOTES[h] ? `${h} (${HALL_NOTES[h]})` : h)).join('')}</optgroup>
        <optgroup label="Around the city">${FOOD_AREAS.map(a => option(a.id, a.name)).join('')}</optgroup>
    `;
}

function fillChips(group, items) {
    document.getElementById(`food-${group}`).innerHTML = items.map(([value, label]) =>
        `<button type="button" class="food-chip" data-group="${group}" data-value="${escapeHtml(value)}" aria-pressed="false">${escapeHtml(label)} <span class="food-chip-count"></span></button>`
    ).join('');
}

function setupFoodEvents() {
    document.getElementById('food-origin').addEventListener('change', () => {
        renderFood();
        const origin = getOrigin();
        map.easeTo({ center: [origin.lon, origin.lat], zoom: 12.5 });
    });
    ['food-range', 'food-milor', 'food-on-map'].forEach(id => {
        document.getElementById(id).addEventListener('change', renderFood);
    });
    document.getElementById('food-clear').addEventListener('click', clearFoodFilters);

    document.addEventListener('click', (e) => {
        const chip = e.target.closest('.food-chip');
        if (chip) {
            const selected = foodFilters[chip.dataset.group];
            const { value } = chip.dataset;
            if (!selected.delete(value)) selected.add(value);
            chip.setAttribute('aria-pressed', selected.has(value));
            renderFood();
        }

        const more = e.target.closest('.food-more');
        if (more) {
            expandedGroups.add(more.dataset.group);
            renderFood();
        }

        // "Food nearby" links in the games table and the map popups
        const nearby = e.target.closest('[data-food-venue]');
        if (nearby) {
            e.preventDefault();
            const select = document.getElementById('food-origin');
            select.value = `hall:${nearby.dataset.foodVenue}`;
            select.dispatchEvent(new Event('change'));
            document.getElementById('food').scrollIntoView({ behavior: 'smooth' });
        }
    });
}

function clearFoodFilters() {
    Object.values(foodFilters).forEach(set => set.clear());
    document.querySelectorAll('.food-chip').forEach(chip => chip.setAttribute('aria-pressed', 'false'));
    document.getElementById('food-milor').checked = false;
    renderFood();
}

function getOrigin() {
    const { value } = document.getElementById('food-origin');
    if (value.startsWith('hall:')) {
        const name = value.slice(5);
        const { lat, lon } = getVenueInfo(name);
        return { name, lat, lon };
    }
    return FOOD_AREAS.find(a => a.id === value);
}

// Add the distance from the chosen spot, and the Marmaray ride when both ends are close to a stop
function withTravel(place, origin, originStop) {
    const km = distanceKm(origin, place);
    const stops = Math.abs(place.station.stop.index - originStop.stop.index);
    const rideWorks = originStop.km <= WALK_FROM_START_KM && place.station.km <= WALK_TO_FOOD_KM && stops > 0;
    return { ...place, km, ride: rideWorks ? { from: originStop.stop.name, to: place.station.stop.name, stops, walk: place.station.km } : null };
}

function renderFood() {
    const origin = getOrigin();
    const originStop = nearestStop(origin);
    document.getElementById('food-station').textContent = originStop.km <= WALK_FROM_START_KM
        ? `Closest Marmaray stop: ${originStop.stop.name}, ${formatKm(originStop.km)} away.`
        : 'No Marmaray stop within walking distance.';

    const inRange = {
        near: p => p.km <= NEAR_KM,
        train: p => p.km <= NEAR_KM || p.ride,
        wider: p => p.km <= WIDER_KM,
        all: () => true
    }[document.getElementById('food-range').value];
    const milorOnly = document.getElementById('food-milor').checked;
    const passes = (place, skipGroup) => (!milorOnly || place.isMilor)
        && Object.keys(foodFilters).every(group => group === skipGroup || !foodFilters[group].size
            || FILTER_VALUES[group](place).some(value => foodFilters[group].has(value)));

    const all = restaurants.map(r => withTravel(r, origin, originStop)).sort((a, b) => a.km - b.km);
    updateChipCounts(all, passes, inRange);

    const matches = all.filter(p => passes(p));
    const withinRange = matches.filter(inRange);
    const places = withinRange.length ? withinRange : matches.slice(0, CLOSEST_FALLBACK);

    const milor = places.filter(p => p.isMilor);
    const others = places.filter(p => !p.isMilor);
    document.getElementById('food-count').textContent = withinRange.length || !places.length
        ? `${places.length} place(s) found, ${milor.length} recommended by Vedat Milor`
        : 'Nothing within that distance. These are the closest matches.';
    document.getElementById('food-results').innerHTML = places.length
        ? renderFoodGroup('milor', "Vedat Milor's picks", "Vedat Milor'un önerileri", milor)
            + renderFoodGroup('others', 'More places', 'Diğer mekanlar', others)
        : '<p class="no-results">Nothing matches these filters. Try removing one.</p>';
    renderFoodMarkers(places);
}

// Show on every filter how many places it would give with the other filters as they are.
// Dimmed: nothing nearby, a click shows the closest matches. Disabled: nothing in the whole city.
function updateChipCounts(all, passes, inRange) {
    document.querySelectorAll('.food-chip').forEach(chip => {
        const { group, value } = chip.dataset;
        const options = all.filter(p => passes(p, group) && FILTER_VALUES[group](p).includes(value));
        const nearby = options.filter(inRange).length;
        chip.querySelector('.food-chip-count').textContent = nearby;
        chip.classList.toggle('none-nearby', !nearby);
        chip.disabled = !options.length && !foodFilters[group].has(value);
    });
}

function renderFoodGroup(key, title, titleTr, places) {
    if (!places.length) return '';
    const shown = expandedGroups.has(key) ? places : places.slice(0, CARDS_PER_GROUP);
    const more = places.length - shown.length;
    return `
        <h3>${title} <span class="tr">${titleTr}</span></h3>
        <div class="food-grid">${shown.map(renderFoodCard).join('')}</div>
        ${more > 0 ? `<button type="button" class="btn-secondary food-more" data-group="${key}">Show ${more} more</button>` : ''}
    `;
}

function formatKm(km) {
    return km < 0.975 ? `${Math.max(50, Math.round(km * 20) * 50)} m` : `${km.toFixed(1)} km`;
}

function formatPrice(place) {
    const budget = BUDGETS[place.budget];
    return place.price_pp
        ? `about ₺${Number(place.price_pp).toLocaleString('en-US')} per person`
        : `${budget.label} per person (our guess)`;
}

function foodLinks(place) {
    const mapUrl = `https://www.google.com/maps/search/${encodeURIComponent(place.map_search || place.name)}/@${place.lat},${place.lon},17z`;
    const links = [`<a href="${mapUrl}" target="_blank" rel="noopener">Map & hours</a>`];
    if (place.milor_video) {
        links.push(`<a href="${escapeHtml(place.milor_video)}" target="_blank" rel="noopener">▶ His video (${escapeHtml(place.milor_video_date)})</a>`);
    }
    if (place.milor_guide) {
        const label = place.milor_guide.includes('hurriyet.com.tr') ? 'His column' : 'His guide';
        links.push(`<a href="${escapeHtml(place.milor_guide)}" target="_blank" rel="noopener">${label}</a>`);
    }
    return links.join('');
}

function renderFoodCard(place) {
    const ride = place.ride && place.km > 1
        ? `<p class="food-ride">🚆 ${escapeHtml(place.ride.from)} → ${escapeHtml(place.ride.to)}, ${place.ride.stops} stop${place.ride.stops > 1 ? 's' : ''}, then ${formatKm(place.ride.walk)}</p>`
        : '';
    return `
        <article class="food-card ${place.isMilor ? 'milor' : ''}">
            ${place.isMilor ? '<span class="milor-badge">★ Vedat Milor</span>' : ''}
            <h4>${escapeHtml(place.name)}</h4>
            <p class="food-meta">${escapeHtml(place.area)} · ${formatKm(place.km)}</p>
            <p class="food-meta"><strong>${BUDGETS[place.budget].symbol}</strong> ${formatPrice(place)}</p>
            ${place.milor_take ? `<p class="milor-take">${escapeHtml(place.milor_take)}</p>` : ''}
            ${place.note ? `<p class="food-note">${escapeHtml(place.note)}</p>` : ''}
            ${ride}
            <p class="food-tags">${[place.culture, ...place.foods].map(t => `<span>${escapeHtml(t)}</span>`).join('')}</p>
            <p class="food-links">${foodLinks(place)}</p>
        </article>
    `;
}

// Small dots on the games map; Milor's picks are gold stars
function renderFoodMarkers(places) {
    foodMarkers.forEach(marker => marker.remove());
    foodMarkers = [];
    if (!document.getElementById('food-on-map').checked) return;

    foodMarkers = places.map(place => {
        const el = document.createElement('div');
        el.className = `food-marker ${place.isMilor ? 'milor' : ''}`;
        el.textContent = place.isMilor ? '★' : '';
        el.title = place.name;
        const popup = new maplibregl.Popup({ offset: 12, maxWidth: '260px' }).setHTML(`
            <div class="popup-content">
                <h4>${escapeHtml(place.name)}</h4>
                <p class="food-meta">${BUDGETS[place.budget].symbol} · ${escapeHtml(place.culture)}</p>
                <p class="food-meta">${escapeHtml(place.milor_take || place.note)}</p>
                <p class="food-links">${foodLinks(place)}</p>
            </div>
        `);
        return new maplibregl.Marker({ element: el }).setLngLat([place.lon, place.lat]).setPopup(popup).addTo(map);
    });
}
