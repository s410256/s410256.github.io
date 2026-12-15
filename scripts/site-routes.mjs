// Public route registry. A new static module only registers its path and metadata here.
export function publicRoutes(site) {
  const brand = site.profile.name;
  const about = (slug, fallbackTitle, fallbackDescription) => {
    const page = site.pages.find(item => item.slug === slug);
    return {
      path: slug + '/', title: page?.title ?? fallbackTitle,
      description: page?.summary ?? fallbackDescription
    };
  };
  return [
    { path: '', title: brand + '｜個人網站與筆記', description: site.profile.intro, homepage: true },
    about('about', '關於', 'Rich Huang 的個人介紹與本站資訊。'),
    { path: 'blog/', title: '筆記', description: '關於遊戲設計、軟體開發和 AI 協作的筆記。' },
    { path: 'blog/tags/', title: '文章標籤', description: '依標籤瀏覽本站正式發布的文章。' },
    { path: 'blog/categories/', title: '文章分類', description: '依分類瀏覽本站正式發布的文章。' },
    { path: 'blog/archive/', title: '文章歸檔', description: '依發布時間瀏覽本站的文章。' },
    ...site.posts.map(post => ({
      path: 'blog/' + post.slug + '/', title: post.title, description: post.summary,
      date: post.date, updated: post.updated, type: 'article'
    })),
    { path: 'projects/', title: '專案與作品', description: '正在做的遊戲、用過的工具，還有留下來的原始碼。' },
    ...site.projects.map(project => ({
      path: 'projects/' + project.slug + '/', title: project.name,
      description: project.description, updated: project.github?.updated
    })),
    about('now', '目前在做什麼', '記錄目前正在進行的專案與關注。'),
    about('timeline', '時間軸', '網站與公開專案上的主要節點。'),
    { path: 'search/', title: '搜尋', description: '搜尋本站公開文章、作品與個人頁面。', noindex: true },
    { path: '404/', title: '找不到頁面', description: '這個網址沒有對應的頁面。', noindex: true, notFound: true },
  ];
}
