using System.Text.RegularExpressions;

namespace IsabgolBroker.Api;

/// <summary>
/// Checks the shape and check digit of a GSTIN. This catches typing mistakes only.
/// It does not prove that the number is active or belongs to the person.
/// </summary>
public static partial class Gstin
{
    const string Alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

    [GeneratedRegex("^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")]
    private static partial Regex Shape();

    public static string Normalize(string? value) => (value ?? "").Replace(" ", "").ToUpperInvariant();

    public static bool IsValid(string gstin) => Shape().IsMatch(gstin) && CheckDigit(gstin[..14]) == gstin[14];

    public static char CheckDigit(string first14)
    {
        var sum = 0;
        for (var i = 0; i < 14; i++)
        {
            var product = Alphabet.IndexOf(first14[i]) * (i % 2 == 0 ? 1 : 2);
            sum += product / 36 + product % 36;
        }
        return Alphabet[(36 - sum % 36) % 36];
    }
}
