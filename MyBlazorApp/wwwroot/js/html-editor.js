window.htmlEditorDraft = {
    load() {
        return localStorage.getItem('myblazorapp.html-editor.draft.v1');
    },

    save(html) {
        localStorage.setItem('myblazorapp.html-editor.draft.v1', html);
    },

    copy(html) {
        return navigator.clipboard.writeText(html);
    }
};
