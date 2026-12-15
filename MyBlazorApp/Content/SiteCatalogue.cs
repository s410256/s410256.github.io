using System.Net.Http.Json;
using System.Text.Json.Serialization;

namespace MyBlazorApp.Content;

// Generated content is the input boundary. Keep the catalogue small; load documents and search separately.
public sealed class SiteCatalogue(HttpClient http)
{
    private Task<SiteData>? catalogue;
    private Task<SearchEntry[]>? search;

    public async Task<SiteData> GetAsync()
    {
        try { return await (catalogue ??= LoadAsync("content/site.json", SiteJsonContext.Default.SiteData)); }
        catch { catalogue = null; throw; }
    }

    public Task<ContentDocument> GetDocumentAsync(DocumentKind kind, string slug) =>
        LoadAsync($"content/docs/{kind.RouteSegment()}/{Uri.EscapeDataString(slug)}.json", SiteJsonContext.Default.ContentDocument);

    public async Task<SearchEntry[]> GetSearchAsync()
    {
        try { return await (search ??= LoadAsync("content/search.json", SiteJsonContext.Default.SearchEntryArray)); }
        catch { search = null; throw; }
    }

    private async Task<T> LoadAsync<T>(string path, System.Text.Json.Serialization.Metadata.JsonTypeInfo<T> json) where T : class =>
        (await http.GetFromJsonAsync(path, json)) ?? throw new InvalidOperationException($"Missing generated content: {path}");
}

public sealed record SiteData(SiteProfile Profile, Post[] Posts, Project[] Projects, ProfilePageInfo[] Pages);
public sealed record SiteProfile(string Name, string Subtitle, string Intro, string? GithubUrl, NavigationEntry[] Navigation);
public sealed record NavigationEntry(string Title, string Url);
public sealed record Post(string Slug, string Title, string Category, string Summary, string Date,
    string? Updated, string ReadTime, string[] Tags);
public sealed record Project(string Slug, string Name, string Category, string Status, string Description,
    string? Url, GithubProjectInfo? Github, ProjectLink[]? Links);
public sealed record ProjectLink(string Title, string Url);
public sealed record GithubProjectInfo(string? Language, string? Updated, int? Stars);
public sealed record ProfilePageInfo(string Slug, string Title, string Summary);
public sealed record ContentDocument(string Html, DocumentHeading[] Headings, bool HasMermaid);
public sealed record DocumentHeading(string Id, string Title, int Level);
public sealed record SearchEntry(string Title, string Url, string Description, string Text, string Kind);

public enum DocumentKind { Blog, Project, Page }

public static class SiteLinks
{
    public static string RouteSegment(this DocumentKind kind) => kind switch
    {
        DocumentKind.Blog => "blog",
        DocumentKind.Project => "projects",
        DocumentKind.Page => "pages",
        _ => throw new ArgumentOutOfRangeException(nameof(kind))
    };

    public static string Post(Post post) => $"blog/{Uri.EscapeDataString(post.Slug)}/";
    public static string Project(Project project) => $"projects/{Uri.EscapeDataString(project.Slug)}/";
    public static string Tag(string tag) => $"blog/?tag={Uri.EscapeDataString(tag)}";
    public static string Category(string name) => $"blog/?category={Uri.EscapeDataString(name)}";

    private static readonly System.Text.RegularExpressions.Regex InternalRoute =
        new(@"\A(?:[a-z0-9]+(?:-[a-z0-9]+)*/)+\z", System.Text.RegularExpressions.RegexOptions.CultureInvariant);

    public static bool IsInternal(string? path) =>
        path == "./" || path is not null && InternalRoute.IsMatch(path);

    public static IEnumerable<NavigationEntry> AppendIfMissingSearch(this IEnumerable<NavigationEntry> items)
    {
        var hasSearch = false;
        foreach (var item in items)
        {
            hasSearch |= item.Url.TrimEnd('/') == "search";
            yield return item;
        }
        if (!hasSearch) yield return new NavigationEntry("搜尋", "search/");
    }

    public static string? ExternalWebUrl(string? href) =>
        Uri.TryCreate(href, UriKind.Absolute, out var url) &&
        (url.Scheme == Uri.UriSchemeHttps || url.Scheme == Uri.UriSchemeHttp) &&
        string.IsNullOrEmpty(url.UserInfo) ? href : null;
}

[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase)]
[JsonSerializable(typeof(SiteData))]
[JsonSerializable(typeof(ContentDocument))]
[JsonSerializable(typeof(SearchEntry[]))]
internal partial class SiteJsonContext : JsonSerializerContext;
