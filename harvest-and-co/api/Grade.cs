namespace IsabgolBroker.Api;

/// <summary>Khakha is the industrial grade powder. Chit is a by-product of milling, like it.</summary>
public enum Product { Husk, Powder, Seed, Khakha, Chit }

/// <summary>Purity in percent. Mesh is for powder only. Null means not stated.</summary>
public record Grade(Product Product, decimal? Purity, int? Mesh)
{
    public GradeView View() => new(Helpers.Text(Product), Purity, Mesh);
}

public static class GradeRules
{
    /// <summary>Returns what is wrong, or null. Any purity is accepted, not only the common grades.</summary>
    public static string? Parse(GradeRequest? body, out Grade grade)
    {
        grade = new Grade(Product.Husk, null, null);
        if (!Enum.GetValues<Product>().Any(p => Helpers.Text(p) == body?.Product)) return "Choose husk, powder, seed, khakha or chit.";
        var product = Enum.GetValues<Product>().First(p => Helpers.Text(p) == body!.Product);
        if (body!.Purity is { } purity && (purity is < 1 or > 100 || decimal.Round(purity, 1) != purity)) return "Enter a purity between 1 and 100%.";
        if (body.Purity is null && product is (Product.Husk or Product.Powder)) return "Choose the purity.";
        if (body.Mesh is not null && product != Product.Powder) return "Mesh size is for powder only.";
        if (body.Mesh is < 10 or > 300) return "Enter a mesh size between 10 and 300.";
        grade = new Grade(product, body.Purity, body.Mesh);
        return null;
    }

    /// <summary>Null when the lot meets what the buyer asked for, otherwise what falls short.</summary>
    public static string? Shortfall(Grade lot, Grade wanted)
    {
        if (wanted.Purity is { } least)
        {
            if (lot.Purity is null) return "Purity not stated";
            if (lot.Purity < least) return $"{lot.Purity:0.#}% is below the {least:0.#}% asked for";
        }
        if (wanted.Mesh is { } mesh && lot.Mesh != mesh) return lot.Mesh is null ? "Mesh not stated" : $"{lot.Mesh} mesh, not {mesh}";
        return null;
    }
}
