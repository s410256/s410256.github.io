namespace MyBlazorApp.Content;

internal static class SiteSearch
{
    public static SearchEntry[] Find(IEnumerable<SearchEntry> items, string query)
    {
        var normalized = Normalize(query);
        var terms = normalized.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)
            .Distinct(StringComparer.Ordinal).Take(8).ToArray();
        if (terms.Length == 0) return [];

        return items.Where(i => SiteLinks.IsInternal(i.Url))
            .Select(item => new { Item = item, Score = Score(item, normalized, terms) })
            .Where(result => result.Score > 0)
            .OrderByDescending(result => result.Score)
            .ThenBy(result => result.Item.Title, StringComparer.Ordinal)
            .Take(50)
            .Select(result => result.Item).ToArray();
    }

    private static int Score(SearchEntry item, string query, string[] terms)
    {
        var title = Normalize(item.Title);
        var description = Normalize(item.Description);
        var text = Normalize(item.Text);
        var score = title.Contains(query, StringComparison.Ordinal) ? 16 : 0;

        foreach (var term in terms)
        {
            if (title.Contains(term, StringComparison.Ordinal)) score += 8;
            else if (description.Contains(term, StringComparison.Ordinal)) score += 4;
            else if (text.Contains(term, StringComparison.Ordinal)) score += 1;
            else return 0;
        }

        return score;
    }

    private static string Normalize(string? text)
    {
        // Fold full-width Latin letters, digits and spaces common in Chinese
        // search queries without relying on ICU normalization in a WASM browser.
        var input = (text ?? "").Trim();
        return string.Create(input.Length, input, static (span, value) =>
        {
            for (var index = 0; index < value.Length; index++)
            {
                var ch = value[index];
                span[index] = ch is >= '\uFF01' and <= '\uFF5E'
                    ? (char)(ch - 0xFEE0) : ch == '\u3000' ? ' ' : ch;
            }
        }).ToUpperInvariant();
    }
}
