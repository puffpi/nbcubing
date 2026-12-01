function showLoadingStatus(container, message = '载入中...') {
    const status = document.createElement('span');
    status.className = 'loading-text';
    if (container.getAttribute('role') !== 'status') status.setAttribute('role', 'status');

    const spinner = document.createElement('span');
    spinner.className = 'spinner';
    spinner.setAttribute('aria-hidden', 'true');
    status.append(spinner, message);
    container.replaceChildren(status);
}
