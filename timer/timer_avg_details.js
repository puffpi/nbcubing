(() => {
    const overlay = document.getElementById('avg-details-popup');
    const card = overlay.querySelector('.edit-score-content');
    let pressedOutside = false;

    document.addEventListener('pointerdown', event => {
        pressedOutside = overlay.style.display === 'flex' && !card.contains(event.target);
    }, true);
    document.addEventListener('click', event => {
        const close = pressedOutside && overlay.style.display === 'flex' && !card.contains(event.target);
        pressedOutside = false;
        if (!close) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        closeAvgDetails();
    }, true);
    overlay.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        closeAvgDetails();
    });
})();
