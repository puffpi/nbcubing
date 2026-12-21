(() => {
    const homeTrack = {
        id: 'calm_minecraft_style_music',
        title: 'Lofi Study',
        artist: 'FASSounds',
        source: 'https://pixabay.com/music/beats-lofi-study-calm-peaceful-chill-hop-112191/',
        sourceLabel: 'Pixabay',
        file: 'music/lofi_study.mp3'
    };
    const tracks = [homeTrack, {
        id: 'dream_culture',
        title: 'Dream Culture',
        artist: 'Kevin MacLeod',
        file: 'music/dream_culture.mp3',
        source: 'https://www.incompetech.com/music/royalty-free/index.html?isrc=USUAN1300046'
    }];
    const favoriteKey = 'nb-timer-music-favorites';
    const page = document.getElementById('sidebar-view-music');
    const audio = page.querySelector('audio');
    const title = page.querySelector('h2');
    const credit = page.querySelector('.timer-music-now p');
    const error = page.querySelector('.timer-music-error');
    const play = page.querySelector('.timer-music-play');
    const seek = page.querySelector('.timer-music-seek');
    const time = page.querySelector('.timer-music-time');
    const favorite = page.querySelector('.timer-music-favorite');
    const volumeButton = page.querySelector('.timer-music-volume-toggle');
    const volumePanel = page.querySelector('.timer-music-volume');
    const volume = volumePanel.querySelector('input');
    const mute = volumePanel.querySelector('button');
    const list = page.querySelector('.timer-music-tracks');
    const savedSection = document.getElementById('music-favorites-section');
    const savedDivider = document.getElementById('music-favorites-divider');
    const savedList = document.getElementById('music-favorites-list');
    const savedPlayButtons = new Map();

    let selected = -1;
    let playRequest;
    let favorites = readFavorites();

    function readFavorites() {
        try {
            const saved = JSON.parse(localStorage.getItem(favoriteKey));
            if (Array.isArray(saved)) return new Set(saved);
        } catch {}
        return new Set();
    }

    const trackButtons = tracks.map((track, index) => {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        const artist = document.createElement('small');
        artist.textContent = track.artist;
        button.append(track.title, artist);
        button.addEventListener('click', () => selectTrack(index, true));
        item.append(button);
        list.append(item);
        return button;
    });

    const knownTracks = new Set(tracks.map(track => track.id));
    let owner = null;
    let pending = new Map();
    let syncing;

    function saveState() {
        try {
            localStorage.setItem(owner ? favoriteKey + ':' + owner : favoriteKey,
                JSON.stringify(owner ? {saved:[...favorites], pending:[...pending]} : [...favorites]));
        } catch {}
    }

    function restoreOwner() {
        const next = accountProfile?.user_id ?? null;
        if (next === owner) return;
        owner = next;
        pending = new Map();
        favorites = owner ? new Set() : readFavorites();
        if (owner) {
            try {
                const state = JSON.parse(localStorage.getItem(favoriteKey + ':' + owner));
                if (state) {
                    favorites = new Set(state.saved);
                    pending = new Map(state.pending);
                } else if (!localStorage.getItem(favoriteKey + ':claimed')) {
                    favorites = readFavorites();
                    pending = new Map([...favorites].filter(id => knownTracks.has(id)).map(id => [id, true]));
                    saveState();
                    localStorage.setItem(favoriteKey + ':claimed', owner);
                }
            } catch {}
        }
        syncFavorite();
        renderFavorites();
    }

    async function refreshFavorites() {
        restoreOwner();
        if (!owner || document.hidden) return;
        if (syncing) return syncing;
        const current = owner;
        const changes = pending;
        const stillCurrent = () => owner === current && pending === changes;
        let fetched = false;
        syncing = (async () => {
            const client = await accountClient();
            while (stillCurrent() && changes.size) {
                const [id, saved] = changes.entries().next().value;
                const table = client.from('music_favorites');
                const result = saved
                    ? await table.insert({user_id:current, track_id:id})
                    : await table.delete().eq('user_id', current).eq('track_id', id);
                if (result.error && !(saved && result.error.code === '23505')) throw result.error;
                if (!stillCurrent()) return;
                if (changes.get(id) === saved) changes.delete(id);
                saveState();
            }
            if (!stillCurrent()) return;
            const {data, error: failure} = await client.from('music_favorites').select('track_id').eq('user_id', current);
            if (failure) throw failure;
            if (!stillCurrent()) return;
            favorites = new Set(data.map(row => row.track_id).filter(id => knownTracks.has(id)));
            for (const [id, saved] of changes) {
                if (saved) favorites.add(id);
                else favorites.delete(id);
            }
            saveState();
            fetched = true;
            syncFavorite();
            renderFavorites();
        })().catch(failure => console.warn('音乐收藏同步失败，将重试', failure)).finally(() => {
            syncing = undefined;
        });
        await syncing;
        if (owner && (!stillCurrent() || (fetched && pending.size))) void refreshFavorites();
    }

    function formatTime(seconds) {
        const total = Number.isFinite(seconds) ? Math.floor(seconds) : 0;
        return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
    }

    function syncProgress() {
        const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
        seek.max = duration;
        seek.disabled = !duration;
        seek.value = audio.currentTime;
        const progress = duration ? Math.min(100, audio.currentTime / duration * 100) : 0;
        seek.style.setProperty('--timer-music-progress', progress + '%');
        time.textContent = formatTime(audio.currentTime) + ' / ' + formatTime(duration);
        seek.setAttribute('aria-valuetext', time.textContent);
    }

    function syncPlayback() {
        play.classList.toggle('is-playing', !audio.paused);
        play.setAttribute('aria-label', audio.paused ? '播放' : '暂停');
        for (const [index, button] of savedPlayButtons) {
            const playing = index === selected && !audio.paused;
            button.classList.toggle('is-playing', playing);
            button.setAttribute('aria-label', (playing ? '停止 ' : '播放 ') + tracks[index].title);
        }
    }

    function syncFavorite() {
        const saved = favorites.has(tracks[selected]?.id);
        favorite.setAttribute('aria-pressed', String(saved));
        favorite.setAttribute('aria-label', saved ? '取消收藏' : '收藏曲目');
    }

    function toggleFavorite(index) {
        restoreOwner();
        const id = tracks[index]?.id;
        if (!id) return;
        if (favorites.has(id)) favorites.delete(id);
        else favorites.add(id);
        if (owner) pending.set(id, favorites.has(id));
        syncFavorite();
        renderFavorites();
        saveState();
        void refreshFavorites();
    }

    function renderFavorites() {
        savedPlayButtons.clear();
        const fragment = document.createDocumentFragment();
        tracks.forEach((track, index) => {
            if (!favorites.has(track.id)) return;

            const row = document.createElement('div');
            row.className = 'card favorite-solve-row favorite-music-row';
            const listen = document.createElement('button');
            listen.type = 'button';
            listen.className = 'favorite-solve-open';
            const trackTitle = document.createElement('strong');
            trackTitle.textContent = track.title;
            const artist = document.createElement('span');
            artist.textContent = track.artist;
            const indicator = play.querySelector('svg').cloneNode(true);
            const stop = indicator.querySelector('.timer-music-pause-icon');
            stop.setAttribute('class', 'favorite-music-stop-icon');
            stop.setAttribute('d', 'M6 6h12v12H6z');
            listen.append(trackTitle, artist, indicator);
            savedPlayButtons.set(index, listen);
            listen.addEventListener('click', () => {
                if (selected === index && !audio.paused) {
                    audio.pause();
                    audio.currentTime = 0;
                } else selectTrack(index, true);
            });

            const remove = favorite.cloneNode(true);
            remove.setAttribute('aria-label', '取消收藏 ' + track.title);
            remove.setAttribute('aria-pressed', 'true');
            remove.addEventListener('click', () => toggleFavorite(index));
            row.append(listen, remove);
            fragment.append(row);
        });
        savedDivider.hidden = savedSection.hidden = !fragment.childElementCount;
        savedList.replaceChildren(fragment);
        syncPlayback();
    }

    function startPlayback() {
        const request = audio.play();
        playRequest = request;
        request.catch(failure => {
            if (playRequest === request && failure.name !== 'AbortError') error.hidden = false;
        }).finally(() => {
            if (playRequest === request) playRequest = undefined;
        });
    }

    function selectTrack(index, shouldPlay = false) {
        const track = tracks[index];
        if (index !== selected || audio.error) {
            trackButtons[selected]?.removeAttribute('aria-current');
            selected = index;
            trackButtons[index].setAttribute('aria-current', 'true');
            title.textContent = track.title;
            credit.textContent = track.artist;
            if (track.source) {
                const source = document.createElement('a');
                source.href = track.source;
                source.target = '_blank';
                source.rel = 'noopener noreferrer';
                source.textContent = track.sourceLabel || 'CC BY 4.0';
                credit.append(' · ', source);
            }
            audio.src = track.file;
            error.hidden = true;
            syncProgress();
            syncFavorite();
        }
        if (shouldPlay) startPlayback();
    }

    function showVolume(open) {
        volumePanel.hidden = !open;
        volumeButton.setAttribute('aria-expanded', String(open));
    }

    function syncVolume() {
        const silent = audio.muted || audio.volume === 0;
        volume.value = audio.muted ? 0 : audio.volume;
        volumeButton.classList.toggle('is-muted', silent);
        mute.textContent = silent ? '取消静音' : '静音';
    }

    for (const event of ['loadedmetadata', 'durationchange', 'timeupdate', 'emptied']) {
        audio.addEventListener(event, syncProgress);
    }
    for (const event of ['play', 'pause', 'ended', 'emptied']) {
        audio.addEventListener(event, syncPlayback);
    }
    audio.addEventListener('playing', () => { error.hidden = true; });
    audio.addEventListener('error', () => { error.hidden = false; });
    audio.addEventListener('ended', () => {
        if (audio.ended) selectTrack((selected + 1) % tracks.length, true);
    });
    audio.addEventListener('volumechange', syncVolume);

    play.addEventListener('click', () => {
        if (!audio.paused) audio.pause();
        else if (audio.error) selectTrack(selected, true);
        else startPlayback();
    });
    seek.addEventListener('input', () => {
        audio.currentTime = seek.valueAsNumber;
        syncProgress();
    });
    favorite.addEventListener('click', () => toggleFavorite(selected));
    window.addEventListener('storage', event => {
        if (owner || (event.key !== favoriteKey && event.key !== null)) return;
        favorites = readFavorites();
        syncFavorite();
        renderFavorites();
    });
    renderFavorites();
    volumeButton.addEventListener('click', () => showVolume(volumePanel.hidden));
    volume.addEventListener('input', () => {
        audio.volume = volume.valueAsNumber;
        audio.muted = volume.valueAsNumber === 0;
    });
    mute.addEventListener('click', () => {
        const silent = audio.muted || audio.volume === 0;
        if (audio.volume === 0) audio.volume = 1;
        audio.muted = !silent;
    });
    page.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || volumePanel.hidden) return;
        showVolume(false);
        volumeButton.focus();
    });
    document.addEventListener('click', event => {
        if (!volumePanel.hidden && !volumePanel.contains(event.target) && !volumeButton.contains(event.target)) showVolume(false);
    });

    window.addEventListener("account-identity-changed", refreshFavorites);
    window.addEventListener("online", refreshFavorites);
    document.addEventListener("visibilitychange", refreshFavorites);
    window.TimerMusic = {
        refreshFavorites,
        stop() {
            audio.pause();
            audio.currentTime = 0;
            showVolume(false);
        },
        setActive(active) {
            if (!active) {
                showVolume(false);
                return;
            }
            if (selected < 0) selectTrack(0);
            void refreshFavorites();
        }
    };
})();

