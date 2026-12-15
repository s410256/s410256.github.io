namespace MyBlazorApp.Content;

internal static class BlogNavigation
{
    private static readonly StringComparer Names = StringComparer.OrdinalIgnoreCase;

    public static IEnumerable<Post> Filter(IEnumerable<Post> posts, string? tag, string? category) =>
        posts.Where(post => (string.IsNullOrWhiteSpace(tag) || post.Tags.Contains(tag, Names)) &&
                           (string.IsNullOrWhiteSpace(category) || Names.Equals(post.Category, category)));

    public static IEnumerable<Post> Related(IEnumerable<Post> posts, Post current) =>
        posts.Where(p => !Names.Equals(p.Slug, current.Slug))
            .Select(p => new
            {
                Post = p,
                Score = 2 * p.Tags.Intersect(current.Tags, Names).Count() + (Names.Equals(p.Category, current.Category) ? 1 : 0)
            })
            .Where(x => x.Score > 0)
            .OrderByDescending(x => x.Score)
            .ThenByDescending(x => x.Post.Date, StringComparer.Ordinal)
            .ThenBy(x => x.Post.Title, StringComparer.Ordinal)
            .Take(3)
            .Select(x => x.Post);
}
