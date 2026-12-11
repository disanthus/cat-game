window.NarrativeText = (() => {
    const escapeHtml = (value) =>
        String(value).replace(/[&<>"']/g, character => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        }[character]));

    function toHtml(text) {
        return escapeHtml(text ?? "").replace(
            /(?<!\*)\*(?![\s*])([^*\r\n]*?[^\s*])\*(?!\*)/g,
            "<em>$1</em>"
        );
    }

    return { escapeHtml, toHtml };
})();
