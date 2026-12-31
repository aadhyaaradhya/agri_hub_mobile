// Uses a file by default. To test on PostgreSQL, give an EMPTY test database (its tables are dropped first):
//   TEST_DATABASE="Host=localhost;Database=isabgol_test;Username=...;Password=..."
// Runs the real API on a spare port with an empty store, and talks to it over HTTP
// the way a curious buyer or supplier with a network tool would.
using System.Diagnostics;
using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using IsabgolBroker.Api;
using Npgsql;

const string OwnerPhone = "9999900001", BaseUrl = "http://127.0.0.1:5099";
var folder = Directory.CreateTempSubdirectory("isabgol-test-").FullName;
var database = Environment.GetEnvironmentVariable("TEST_DATABASE");
if (database is not null)
{
    if (!database.Contains("test", StringComparison.OrdinalIgnoreCase)) throw new Exception("The name of the test database must contain \"test\".");
    await using var source = NpgsqlDataSource.Create(database);
    await using var clean = source.CreateCommand("drop schema public cascade; create schema public");
    await clean.ExecuteNonQueryAsync();
}
Console.WriteLine($"Storage: {(database is null ? "file" : "PostgreSQL")}");
var start = new ProcessStartInfo("dotnet", [typeof(IsabgolBroker.Api.Gstin).Assembly.Location]) { WorkingDirectory = folder, RedirectStandardOutput = true };
foreach (var (key, value) in new Dictionary<string, string>
{
    ["ASPNETCORE_ENVIRONMENT"] = "Development", ["ASPNETCORE_URLS"] = BaseUrl,
    ["Owner__Phone"] = OwnerPhone, ["Owner__BrokerCode"] = "ISAB01", ["Storage__Path"] = Path.Combine(folder, "store.json"),
    ["WhatsApp__PhoneNumberId"] = "555", ["WhatsApp__AccessToken"] = "token", ["WhatsApp__AppSecret"] = "secret", ["WhatsApp__VerifyToken"] = "verify",
    ["WhatsApp__BaseUrl"] = "http://127.0.0.1:5098", ["WhatsApp__AppLink"] = "https://example.com/app",
    ["ConnectionStrings__Database"] = database ?? "",
}) start.Environment[key] = value;
using var meta = new FakeWhatsApp();
var server = StartServer();
Process StartServer()
{
    var process = Process.Start(start)!;
    process.OutputDataReceived += (_, _) => { };
    process.BeginOutputReadLine();
    return process;
}

int passed = 0, failed = 0;
var serial = 1000;
var Husk98 = new { product = "husk", purity = 98 };
try
{
    var anyone = new Client();
    await Ready();
    async Task Ready()
    {
        for (var i = 0; ; i++)
        {
            try { await anyone.Get("/health"); break; }
            catch (HttpRequestException) when (i < 100) { await Task.Delay(100); }
        }
    }

    Section("GST number");
    Check("accepts a valid number", IsabgolBroker.Api.Gstin.IsValid("27AAPFU0939F1ZV"));
    Check("rejects a wrong check digit", !IsabgolBroker.Api.Gstin.IsValid("27AAPFU0939F1ZW"));
    Check("rejects two swapped digits", !IsabgolBroker.Api.Gstin.IsValid("27AAPFU9039F1ZV"));

    Section("Login code");
    Check("rejects a bad mobile number", (await anyone.Post("/auth/otp", new { phone = "12345" })).Status == HttpStatusCode.BadRequest);
    var code = await Code("9000000001");
    var wrong = code == "000000" ? "111111" : "000000";
    Check("rejects a wrong code", (await anyone.Post("/auth/verify", new { phone = "9000000001", code = wrong })).Status == HttpStatusCode.BadRequest);
    Check("accepts the right code", (await anyone.Post("/auth/verify", new { phone = "9000000001", code })).Ok);
    Check("a code works only once", !(await anyone.Post("/auth/verify", new { phone = "9000000001", code })).Ok);
    code = await Code("9000000002");
    wrong = code == "000000" ? "111111" : "000000";
    for (var i = 0; i < 5; i++) await anyone.Post("/auth/verify", new { phone = "9000000002", code = wrong });
    Check("five wrong tries cancel the code", !(await anyone.Post("/auth/verify", new { phone = "9000000002", code })).Ok);
    for (var i = 0; i < 4; i++) await anyone.Post("/auth/otp", new { phone = "9000000002" });
    Check("too many codes are refused", (await anyone.Post("/auth/otp", new { phone = "9000000002" })).Status == HttpStatusCode.TooManyRequests);
    Check("no login, no data", (await anyone.Get("/offers")).Status == HttpStatusCode.Unauthorized);

    Section("Registration and approval");
    var owner = await Login(OwnerPhone);
    var supplier = await Login("9000000011");
    Check("a wrong broker code is refused", !(await Register(supplier, "supplier", "NOPE00")).Ok);
    Check("nobody can register as super admin", !(await Register(supplier, "superadmin", "ISAB01")).Ok);
    Check("a bad GST number is refused", !(await supplier.Post("/register", new { role = "supplier", name = "A", company = "B", city = "C", gstin = "24ABCDE1234F1Z0", brokerCode = "ISAB01" })).Ok);
    Check("a supplier can register", (await Register(supplier, "supplier", "ISAB01")).Ok);
    foreach (var path in new[] { "/offers", "/inquiries", "/market", "/people" })
        Check($"before approval, {path} is closed", (await supplier.Get(path)).Status == HttpStatusCode.Forbidden);
    Check("a supplier can't approve anyone", (await supplier.Post($"/people/{Guid.NewGuid()}/decision", new { approve = true })).Status == HttpStatusCode.Forbidden);
    await ApproveAll(owner);
    Check("after approval, supply opens", (await supplier.Get("/offers")).Ok);
    var rejected = await Login("9000000019");
    await Register(rejected, "buyer", "ISAB01");
    var id = (await owner.Get("/people")).Json.EnumerateArray().First(p => p.GetProperty("status").GetString() == "pending").GetProperty("id").GetString();
    await owner.Post($"/people/{id}/decision", new { approve = false, reason = "Wrong company name" });
    Check("a rejected person sees the reason", (await rejected.Get("/me")).Body.Contains("Wrong company name"));
    Check("and can apply again", (await Register(rejected, "buyer", "ISAB01")).Ok);

    Section("Price privacy");
    var supplier2 = await Login("9000000012");
    var buyer = await Login("9000000013");
    await Register(supplier2, "supplier", "ISAB01");
    await Register(buyer, "buyer", "ISAB01");
    await ApproveAll(owner);
    var offer = await supplier.Post("/offers", new { grade = Husk98, quantityKg = 10_000, askingPricePerKg = 511.25 });
    await supplier2.Post("/offers", new { grade = Husk98, quantityKg = 5_000, askingPricePerKg = 622.75 });
    await buyer.Post("/inquiries", new { grade = Husk98, quantityKg = 7_000 });
    var offerId = offer.Json.GetProperty("id").GetString();
    Check("the broker can set a negotiated price", (await owner.Put($"/offers/{offerId}/negotiated-price", new { pricePerKg = 498.5 })).Ok);
    var full = (await owner.Get("/offers")).Body;
    Check("the broker sees every price", full.Contains("511.25") && full.Contains("622.75") && full.Contains("498.5"));

    var own = (await supplier.Get("/offers")).Body;
    Check("a supplier sees the price they asked", own.Contains("511.25"));
    Check("a supplier doesn't see the negotiated price", !own.Contains("498.5") && !own.Contains("negotiated", StringComparison.OrdinalIgnoreCase));
    Check("a supplier doesn't see another supplier's lot", !own.Contains("622.75"));
    Check("a supplier can't set a negotiated price", (await supplier.Put($"/offers/{offerId}/negotiated-price", new { pricePerKg = 900 })).Status == HttpStatusCode.Forbidden);
    Check("a supplier can't read inquiries", (await supplier.Get("/inquiries")).Status == HttpStatusCode.Forbidden);
    Check("a supplier can't close another's lot", (await supplier2.Post($"/offers/{offerId}/close", new { })).Status == HttpStatusCode.NotFound);

    Check("a buyer can't read supply", (await buyer.Get("/offers")).Status == HttpStatusCode.Forbidden);
    Check("a buyer can't read people", (await buyer.Get("/people")).Status == HttpStatusCode.Forbidden);
    var everything = "";
    foreach (var path in new[] { "/me", "/market", "/inquiries", "/offers", "/people" }) everything += (await buyer.Get(path)).Body;
    Check("nothing a buyer can read mentions a price", !everything.Contains("price", StringComparison.OrdinalIgnoreCase) && !Plain(everything).Contains("511") && !Plain(everything).Contains("622") && !Plain(everything).Contains("498"));
    var market = (await buyer.Get("/market")).Json;
    Check("a buyer sees quantity by grade only", market.GetProperty("supplyKg").GetInt64() == 15_000 && market.GetProperty("grades").EnumerateArray().All(g => g.EnumerateObject().Count() == 4));

    Section("Separate brokers");
    var broker2 = await Login("9000000021");
    await Register(broker2, "broker", "");
    Check("a new broker waits for the super admin", (await broker2.Get("/people")).Status == HttpStatusCode.Forbidden);
    await ApproveAll(owner);
    var broker2Code = (await broker2.Get("/me")).Json.GetProperty("brokerCode").GetString();
    Check("an approved broker gets a code", broker2Code?.Length == 6);
    Check("broker 2 sees none of broker 1's lots", (await broker2.Get("/offers")).Body == "[]");
    Check("broker 2 sees none of broker 1's people", (await broker2.Get("/people")).Body == "[]");
    Check("broker 2 can't touch broker 1's price", (await broker2.Put($"/offers/{offerId}/negotiated-price", new { pricePerKg = 1 })).Status == HttpStatusCode.NotFound);
    var supplier3 = await Login("9000000022");
    await Register(supplier3, "supplier", broker2Code!);
    var pending = (await broker2.Get("/people")).Json[0].GetProperty("id").GetString();
    Check("broker 1 can't decide on broker 2's supplier", (await owner.Post($"/people/{pending}/decision", new { approve = true })).Status == HttpStatusCode.NotFound);
    Check("broker 1 can't log supply for broker 2's supplier", !(await owner.Post("/offers", new { grade = Husk98, supplierId = pending, quantityKg = 1000, askingPricePerKg = 10 })).Ok);

    Section("Entering things on someone's behalf");
    var added = await owner.Post("/people", new { role = "buyer", phone = "9000000031", name = "Phone Buyer", company = "Calls Only", city = "Rajkot", gstin = NextGstin() });
    Check("the broker can add a buyer", added.Ok);
    Check("and log their inquiry", (await owner.Post("/inquiries", new { grade = Husk98, buyerId = added.Json.GetProperty("id").GetString(), quantityKg = 3_000 })).Ok);
    Check("that buyer is recognised when they log in", (await (await Login("9000000031")).Get("/inquiries")).Json.GetArrayLength() == 1);
    Check("a zero quantity is refused", !(await owner.Post("/inquiries", new { grade = Husk98, buyerId = added.Json.GetProperty("id").GetString(), quantityKg = 0 })).Ok);
    Check("a closed lot leaves the total", (await supplier.Post($"/offers/{offerId}/close", new { })).Ok && (await owner.Get("/market")).Json.GetProperty("supplyKg").GetInt64() == 5_000);

    Section("Type and purity");
    async Task<bool> Accepts(object grade) => (await supplier2.Post("/offers", new { grade, quantityKg = 1, askingPricePerKg = 5 })).Ok;
    foreach (var purity in new[] { 99, 98, 95, 90, 85, 80, 70, 97.5 }) Check($"accepts husk {purity}%", await Accepts(new { product = "husk", purity }));
    Check("accepts powder with a mesh size", await Accepts(new { product = "powder", purity = 95, mesh = 60 }));
    Check("accepts seed without a purity", await Accepts(new { product = "seed" }));
    Check("refuses husk without a purity", !await Accepts(new { product = "husk" }));
    Check("refuses 101%", !await Accepts(new { product = "husk", purity = 101 }));
    Check("refuses mesh on husk", !await Accepts(new { product = "husk", purity = 98, mesh = 60 }));
    Check("refuses an unknown product", !await Accepts(new { product = "rice", purity = 98 }));

    // A fresh broker, so quantities are easy to follow.
    Section("Matching");
    await ApproveAll(broker2);
    var asker = await Login("9000000041");
    var asker2 = await Login("9000000042");
    await Register(asker, "buyer", broker2Code!);
    await Register(asker2, "buyer", broker2Code!);
    await ApproveAll(broker2);
    async Task<string> Lot(object grade, int kg, double price) => Id(await supplier3.Post("/offers", new { grade, quantityKg = kg, askingPricePerKg = price, note = "from SecretMill" }));
    var lot99 = await Lot(new { product = "husk", purity = 99 }, 10_000, 731.25);
    var lot98 = await Lot(Husk98, 10_000, 712.75);
    var lot85 = await Lot(new { product = "husk", purity = 85 }, 10_000, 433.25);
    var seed = await Lot(new { product = "seed" }, 10_000, 144.25);
    var want = Id(await asker.Post("/inquiries", new { grade = Husk98, quantityKg = 8_000 }));
    var want2 = Id(await asker2.Post("/inquiries", new { grade = Husk98, quantityKg = 9_000 }));
    var found = (await broker2.Get($"/inquiries/{want}/candidates")).Json.EnumerateArray().ToList();
    Check("candidates are the same product only", found.Count == 3);
    Check("closest purity that fits comes first", found[0].GetProperty("offer").GetProperty("id").GetString() == lot98);
    Check("purity that's too low is flagged and last", found[2].GetProperty("offer").GetProperty("id").GetString() == lot85 && !found[2].GetProperty("fits").GetBoolean());
    object Pair(string offerId, string inquiryId, int kg, bool acceptLowerGrade = false) => new { offerId, inquiryId, quantityKg = kg, acceptLowerGrade };
    Check("seed can't go to a husk buyer", !(await broker2.Post("/matches", Pair(seed, want, 1_000, true))).Ok);
    Check("lower purity needs a clear yes", !(await broker2.Post("/matches", Pair(lot85, want, 1_000))).Ok && (await broker2.Post("/matches", Pair(lot85, want, 1_000, true))).Ok);
    Check("can't match more than the buyer wants", !(await broker2.Post("/matches", Pair(lot98, want, 9_000))).Ok);
    var match = Id(await broker2.Post("/matches", Pair(lot98, want, 8_000)));
    var match2 = Id(await broker2.Post("/matches", Pair(lot98, want2, 9_000)));
    Check("the same pair can't be matched twice", (await broker2.Post("/matches", Pair(lot98, want, 1_000))).Status == HttpStatusCode.Conflict);
    Check("another broker can't see or move a match", (await owner.Get("/matches")).Body == "[]" && (await owner.Post($"/matches/{match}/cancel", new { })).Status == HttpStatusCode.NotFound);
    Check("a supplier can't read matches", (await supplier3.Get("/matches")).Status == HttpStatusCode.Forbidden);
    Check("a buyer can't make a match", (await asker.Post("/matches", Pair(lot99, want, 1_000))).Status == HttpStatusCode.Forbidden);
    Check("a buyer sees nothing before a sample is sent", (await asker.Get("/matches")).Body == "[]");

    Section("Samples");
    Check("can't send a sample you don't have", !(await broker2.Post($"/matches/{match}/send-sample", new { })).Ok);
    var sample = await broker2.Post($"/offers/{lot98}/sample", new { });
    var sampleId = Id(sample);
    var sampleCode = sample.Json.GetProperty("code").GetString()!;
    var asked = await supplier3.Get("/samples");
    Check("the supplier sees the request", asked.Json.GetArrayLength() == 1);
    Check("but not the buyers' code", !asked.Body.Contains(sampleCode) && !asked.Body.Contains("code", StringComparison.OrdinalIgnoreCase));
    Check("another supplier can't touch it", (await supplier2.Post($"/samples/{sampleId}/sent", new { })).Status == HttpStatusCode.NotFound);
    Check("the supplier marks it sent", (await supplier3.Post($"/samples/{sampleId}/sent", new { courier = "SupplierCourier 77" })).Ok);
    Check("the broker marks it received", (await broker2.Post($"/samples/{sampleId}/received", new { })).Ok);
    Check("one sample goes to two buyers", (await broker2.Post($"/matches/{match}/send-sample", new { courier = "Post 1" })).Ok && (await broker2.Post($"/matches/{match2}/send-sample", new { })).Ok);
    var seen = await asker.Get("/matches");
    Check("the buyer sees the code and grade", seen.Body.Contains(sampleCode) && seen.Json.GetArrayLength() == 1);
    everything = seen.Body + (await asker.Get("/market")).Body + (await asker.Get("/inquiries")).Body + (await asker.Get("/me")).Body;
    Check("the buyer sees no price", !everything.Contains("price", StringComparison.OrdinalIgnoreCase) && !Plain(everything).Contains("712") && !Plain(everything).Contains("731"));
    Check("the buyer sees no trace of the supplier", !everything.Contains("supplier", StringComparison.OrdinalIgnoreCase) && !everything.Contains("SecretMill") && !everything.Contains(lot98));
    Check("the buyer can't read samples", (await asker.Get("/samples")).Status == HttpStatusCode.Forbidden);
    Check("a buyer can't answer for another", (await asker2.Post($"/matches/{match}/verdict", new { approve = true })).Status == HttpStatusCode.NotFound);
    Check("the buyer approves", (await asker.Post($"/matches/{match}/verdict", new { approve = true, feedback = "Good swell" })).Ok);
    Check("and can't change the answer", (await asker.Post($"/matches/{match}/verdict", new { approve = false })).Status == HttpStatusCode.Conflict);
    Check("the broker enters an answer given by phone", (await broker2.Post($"/matches/{match2}/verdict", new { approve = true })).Ok);

    Section("Booking");
    Check("matching alone sets nothing aside", (await broker2.Get("/market")).Json.GetProperty("supplyKg").GetInt64() == 40_000);
    Check("the broker books part of a lot", (await broker2.Post($"/matches/{match}/book", Booking(8_000))).Ok);
    Check("the same stock can't be sold twice", !(await broker2.Post($"/matches/{match2}/book", Booking(9_000))).Ok);
    Check("what is left can be", (await broker2.Post($"/matches/{match2}/book", Booking(2_000))).Ok);
    var left = (await broker2.Get("/market")).Json;
    Check("booked quantity leaves both totals", left.GetProperty("supplyKg").GetInt64() == 30_000 && left.GetProperty("demandKg").GetInt64() == 7_000);
    await broker2.Post($"/matches/{match}/cancel", new { });
    Check("cancelling gives it back", (await broker2.Get("/market")).Json.GetProperty("supplyKg").GetInt64() == 38_000);
    var third = Id(await broker2.Post("/matches", Pair(lot99, want, 1_000)));
    await supplier3.Post($"/offers/{lot99}/close", new { });
    Check("closing a lot ends its open matches", (await broker2.Post($"/matches/{third}/skip-sample", new { })).Status == HttpStatusCode.Conflict);

    Section("Trader and broker deals");
    var boss = await Login("9000000051");
    await Register(boss, "broker", "");
    await ApproveAll(owner);
    var bossCode = (await boss.Get("/me")).Json.GetProperty("brokerCode").GetString()!;
    Check("new deals start as trader", (await boss.Get("/me")).Json.GetProperty("dealMode").GetString() == "trader");
    Check("the default can be changed", (await boss.Put("/settings", new { dealMode = "broker" })).Ok && (await boss.Get("/me")).Body.Contains("\"dealMode\":\"broker\""));
    var mill = await Login("9000000052");
    var shop = await Login("9000000053");
    await Register(mill, "supplier", bossCode);
    await Register(shop, "buyer", bossCode);
    await ApproveAll(boss);
    async Task<string> Approved(int kg)
    {
        var lot = Id(await mill.Post("/offers", new { grade = Husk98, quantityKg = kg, askingPricePerKg = 505.75 }));
        var ask = Id(await shop.Post("/inquiries", new { grade = Husk98, quantityKg = kg }));
        var m = Id(await boss.Post("/matches", Pair(lot, ask, kg)));
        await boss.Post($"/matches/{m}/skip-sample", new { });
        return m;
    }
    JsonElement Deal(Reply reply) => reply.Json.GetProperty("deal");
    decimal Number(JsonElement deal, string name) => deal.GetProperty(name).GetDecimal();
    async Task<string> Everything(Client who)
    {
        var all = "";
        foreach (var path in new[] { "/me", "/market", "/offers", "/inquiries", "/matches", "/samples", "/my-sales", "/money", "/people" }) all += (await who.Get(path)).Body;
        return all;
    }

    var trade = await Approved(10_000);
    var booked = await boss.Post($"/matches/{trade}/book", Booking(10_000, buy: 498.5, sell: 514.25, gst: 5, buyerDays: 15));
    Check("trader: buyer pays the selling price with GST", Number(Deal(booked), "buyerTotal") == 5_399_625m);
    Check("trader: supplier gets the buying price with GST", Number(Deal(booked), "supplierTotal") == 5_234_250m);
    Check("trader: earning is the difference", Number(Deal(booked), "earning") == 157_500m);
    var seenBySupplier = await Everything(mill);
    Check("the supplier sees the booked sale", (await mill.Get("/my-sales")).Json.GetArrayLength() == 1);
    Check("but no buying price, selling price, amount or buyer", new[] { "498.5", "514.25", "5234250", "5399625", "157500", "buyer" }.All(x => !seenBySupplier.Contains(x)));
    var seenByBuyer = await Everything(shop);
    Check("a price agreed by phone never reaches the buyer's app", new[] { "498.5", "505.75", "514.25", "5399625", "157500" }.All(x => !seenByBuyer.Contains(x)));

    var split = await Approved(10_000);
    Check("broker: two different prices are refused", !(await boss.Post($"/matches/{split}/book", Booking(10_000, "broker", 500, 510, brokerage: 1))).Ok);
    Check("trader: brokerage is refused", !(await boss.Post($"/matches/{split}/book", Booking(10_000, "trader", 500, 510, brokerage: 1))).Ok);
    booked = await boss.Post($"/matches/{split}/book", Booking(10_000, "broker", 500, 500, brokerage: 1));
    Check("broker: ₹1 a kilo from each side on 10 tons is ₹20,000", Number(Deal(booked), "earning") == 20_000m);
    Check("broker: buyer pays it on top", Number(Deal(booked), "buyerTotal") == 5_010_000m);
    Check("broker: it is kept back from the supplier", Number(Deal(booked), "supplierTotal") == 4_990_000m);

    var taxed = await Approved(10_000);
    booked = await boss.Post($"/matches/{taxed}/book", Booking(10_000, "broker", 500, 500, brokerage: 1, gst: 5, brokerageGst: 18));
    Check("goods and brokerage each carry their own GST", Number(Deal(booked), "buyerTotal") == 5_261_800m && Number(Deal(booked), "supplierTotal") == 5_238_200m && Number(Deal(booked), "earning") == 20_000m);

    Section("Private quotes");
    var quoted = await Approved(2_000);
    Check("only the broker can quote", (await mill.Post($"/matches/{quoted}/quote", new { pricePerKg = 520.5, brokeragePerKg = 0, validHours = 24 })).Status == HttpStatusCode.Forbidden);
    Check("the broker sends a quote", (await boss.Post($"/matches/{quoted}/quote", new { pricePerKg = 520.5, brokeragePerKg = 0, validHours = 24 })).Ok);
    Check("this buyer sees it", (await shop.Get("/matches")).Body.Contains("520.5"));
    var shop2 = await Login("9000000054");
    await Register(shop2, "buyer", bossCode);
    await ApproveAll(boss);
    Check("no other buyer and no supplier does", !(await Everything(shop2)).Contains("520.5") && !(await Everything(mill)).Contains("520.5"));
    Check("another buyer can't answer it", (await shop2.Post($"/matches/{quoted}/quote/answer", new { answer = "accepted" })).Status == HttpStatusCode.NotFound);
    Check("the buyer accepts", (await shop.Post($"/matches/{quoted}/quote/answer", new { answer = "accepted" })).Ok);
    Check("an accepted price can't be changed when booking", !(await boss.Post($"/matches/{quoted}/book", Booking(2_000, buy: 500, sell: 525))).Ok);
    Check("booking at the accepted price works", (await boss.Post($"/matches/{quoted}/book", Booking(2_000, buy: 500, sell: 520.5))).Ok);
    seenByBuyer = await Everything(shop);
    Check("the buyer then sees their total, and not the buying price", seenByBuyer.Contains("1041000") && !seenByBuyer.Contains("buyPrice") && !seenByBuyer.Contains("earning"));

    Section("Goods and money");
    object Pay(string side, decimal amount, bool aheadOfBuyer = false) => new { side, amount, reference = "UTR1", aheadOfBuyer };
    Check("can't deliver before dispatch", !(await boss.Post($"/matches/{trade}/delivered", new { })).Ok);
    Check("the broker dispatches", (await boss.Post($"/matches/{trade}/dispatch", new { transport = "GJ 02 AB 1234" })).Ok);
    Check("no due date before delivery", Deal((await boss.Post($"/matches/{trade}/payments", Pay("buyer", 1_000_000)))).GetProperty("buyerDueOn").ValueKind == JsonValueKind.Null);
    booked = await boss.Post($"/matches/{trade}/delivered", new { });
    var india = DateOnly.FromDateTime(DateTime.UtcNow.AddMinutes(330));
    Check("15 days count from delivery", Deal(booked).GetProperty("buyerDueOn").GetString() == india.AddDays(15).ToString("yyyy-MM-dd"));
    Check("paying the supplier ahead of the buyer is stopped", !(await boss.Post($"/matches/{trade}/payments", Pay("supplier", 1_000_001))).Ok);
    Check("unless the broker says so", (await boss.Post($"/matches/{trade}/payments", Pay("supplier", 1_000_001, true))).Ok);
    Check("nobody can pay more than is owed", !(await boss.Post($"/matches/{trade}/payments", Pay("buyer", 4_399_625.01m))).Ok);
    Check("a deal with money on it can't be cancelled", !(await boss.Post($"/matches/{trade}/cancel", new { })).Ok);
    booked = await boss.Post($"/matches/{trade}/payments", Pay("buyer", 4_399_625m));
    var money = (await boss.Get("/money")).Json;
    Check("money held for suppliers is what is still owed to them", Number(money, "heldForSuppliers") == 4_234_249m);
    Check("the buyer's app says paid", (await shop.Get("/matches")).Json.EnumerateArray().First(m => m.GetProperty("id").GetString() == trade).GetProperty("deal").GetProperty("paid").GetBoolean());
    booked = await boss.Post($"/matches/{trade}/payments", Pay("supplier", 4_234_249m));
    Check("the deal closes when both sides are settled", Deal(booked).GetProperty("stage").GetString() == "closed");
    Check("the profit counts as earned", Number((await boss.Get("/money")).Json, "earnedOnClosed") == 157_500m);
    var last = Deal(booked).GetProperty("payments")[0].GetProperty("id").GetString();
    Check("a wrong payment can be removed", Deal(await boss.Delete($"/matches/{trade}/payments/{last}")).GetProperty("stage").GetString() != "closed");
    Check("buyers and suppliers can't record payments or read money", (await shop.Post($"/matches/{trade}/payments", Pay("buyer", 1))).Status == HttpStatusCode.Forbidden && (await mill.Get("/money")).Status == HttpStatusCode.Forbidden);
    Check("another broker can't touch the deal", (await owner.Post($"/matches/{trade}/payments", Pay("buyer", 1))).Status == HttpStatusCode.NotFound);
    var advance = await Approved(1_000);
    await boss.Post($"/matches/{advance}/book", Booking(1_000, buyerTerms: "advance"));
    Check("dispatch waits for an agreed advance", !(await boss.Post($"/matches/{advance}/dispatch", new { })).Ok && (await boss.Post($"/matches/{advance}/dispatch", new { withoutAdvance = true })).Ok);

    Section("WhatsApp");
    Check("Meta's check of our address works", (await anyone.Get("/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verify&hub.challenge=42")).Body == "42");
    Check("a wrong token doesn't", (await anyone.Get("/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=42")).Status == HttpStatusCode.Forbidden);
    var (dealer, farmer, foods) = (await Login("9000000061"), await Login("9000000062"), await Login("9000000063"));
    await Register(dealer, "broker", "", "en");
    await ApproveAll(owner);
    var dealerCode = (await dealer.Get("/me")).Json.GetProperty("brokerCode").GetString()!;
    await Register(farmer, "supplier", dealerCode, "gu");
    var approval = await meta.Next("9000000061", "approval_needed");
    Check("the broker hears about a new registration", approval.Values.SequenceEqual(["Test Company", "Unjha"]));
    await Register(foods, "buyer", dealerCode, "hi");
    await ApproveAll(dealer);
    Check("approval reaches the person in their language", (await meta.Next("9000000062", "account_approved")).Language == "gu" && (await meta.Next("9000000063", "account_approved")).Language == "hi");
    var stock = Id(await farmer.Post("/offers", new { grade = Husk98, quantityKg = 10_000, askingPricePerKg = 505.75 }));
    var need = Id(await foods.Post("/inquiries", new { grade = Husk98, quantityKg = 8_000 }));
    object Coa(string testedOn = "2026-01-05", object? results = null) => new { batchNo = "GK/1", manufacturer = "SecretMaker", testedBy = "Lab One", reportNo = "R1", testedOn, mfgMonth = "2025-12", expMonth = "2028-11", batchKg = 10_000, method = "USP", results = results ?? new Dictionary<string, string> { ["purity"] = "98.4", ["lead"] = "<3", ["ecoli"] = "pass" } };
    var paper = $"/offers/{stock}/certificate";
    Check("only the lot's own broker saves its certificate", (await farmer.Put(paper, Coa())).Status == HttpStatusCode.Forbidden && (await foods.Put(paper, Coa())).Status == HttpStatusCode.Forbidden && (await owner.Put(paper, Coa())).Status == HttpStatusCode.NotFound && (await new Client().Put(paper, Coa())).Status == HttpStatusCode.Unauthorized);
    Check("nothing to remove yet", (await dealer.Delete(paper)).Status == HttpStatusCode.NotFound);
    Check("wrong certificates are refused", !(await dealer.Put(paper, new { })).Ok && !(await dealer.Put(paper, Coa("2099-01-01"))).Ok && !(await dealer.Put(paper, Coa("2026-02-31"))).Ok && !(await dealer.Put(paper, Coa(results: new { purity = (string?)null }))).Ok && !(await dealer.Put(paper, Coa(results: new { gold = "1" }))).Ok && !(await dealer.Put(paper, Coa(results: new { purity = "98.4\n" }))).Ok);
    Check("the broker saves a certificate", (await dealer.Put(paper, Coa())).Ok && (await dealer.Get("/offers")).Json[0].GetProperty("certificate").GetProperty("results").GetProperty("lead").GetString() == "<3");
    Check("a certificate is for husk only", !(await dealer.Put($"/offers/{stock}", new { grade = new { product = "seed", purity = 98 }, quantityKg = 10_000, askingPricePerKg = 505.75 })).Ok);
    Check("the supplier and the buyer see nothing of it", !((await farmer.Get("/offers")).Body + (await foods.Get("/inquiries")).Body + (await foods.Get("/market")).Body + (await farmer.Get("/me")).Body).Contains("SecretMaker"));
    var heading = new { company = "Dealer & Co", address = "Unjha", phone = "", email = "", gstin = "" };
    Check("only a broker has a heading", (await farmer.Put("/letterhead", heading)).Status == HttpStatusCode.Forbidden && !(await dealer.Put("/letterhead", new { })).Ok && (await dealer.Put("/letterhead", heading)).Ok && (await dealer.Get("/me")).Json.GetProperty("letterhead").GetProperty("company").GetString() == "Dealer & Co" && !(await foods.Get("/me")).Body.Contains("Dealer & Co"));
    Check("the broker hears about new supply and demand", (await meta.Next("9000000061", "new_supply")).Values[1] == "Husk 98%" && (await meta.Next("9000000061", "new_demand")).Values[2] == "8 tons");
    var chat = Id(await dealer.Post("/matches", Pair(stock, need, 8_000)));
    await dealer.Post($"/offers/{stock}/sample", new { });
    var ask1 = await meta.Next("9000000062", "sample_needed");
    Check("the supplier is asked for a sample, in Gujarati", ask1.Values[1] == "ભૂસી 98%" && ask1.Values[2] == "10 ટન" && ask1.Payloads.Length == 1);
    Check("a tap without Meta's signature is refused", (await meta.Tap(ask1, "9000000062", 0, signature: "sha256=00")) == HttpStatusCode.Forbidden && (await dealer.Get("/samples")).Json[0].GetProperty("status").GetString() == "requested");
    await meta.Tap(ask1, "9000000063", 0);
    Check("a tap from another number does nothing", (await dealer.Get("/samples")).Json[0].GetProperty("status").GetString() == "requested");
    await meta.Tap(ask1, "9000000062", 0);
    Check("the supplier's tap marks it sent", (await dealer.Get("/samples")).Json[0].GetProperty("status").GetString() == "sent");
    Check("and the broker is told", (await meta.Next("9000000061", "sample_coming")).Values[0] == "Test Company");
    await dealer.Post($"/samples/{(await dealer.Get("/samples")).Json[0].GetProperty("id").GetString()}/received", new { });
    await dealer.Post($"/matches/{chat}/send-sample", new { courier = "Line one\nline   two" });
    var trial = await meta.Next("9000000063", "sample_sent");
    Check("line breaks are cleaned, as WhatsApp requires", trial.Values[4] == "Line one line two");
    await meta.Tap(trial, "9000000063", 0);
    Check("the buyer approves by tapping", (await dealer.Get("/matches")).Json[0].GetProperty("status").GetString() == "approved");
    await dealer.Post($"/matches/{chat}/quote", new { pricePerKg = 520.5, brokeragePerKg = 0, validHours = 24 });
    var oldQuote = await meta.Next("9000000063", "price_quote");
    Check("a quote carries the price and total", oldQuote.Values[3] == "₹520.50" && oldQuote.Values[4] == "₹41,64,000");
    await dealer.Post($"/matches/{chat}/quote", new { pricePerKg = 531, brokeragePerKg = 0, validHours = 24 });
    var newQuote = await meta.Next("9000000063", "price_quote");
    await meta.Tap(oldQuote, "9000000063", 0);
    string QuoteStatus(Reply matches) => matches.Json[0].GetProperty("quote").GetProperty("status").GetString()!;
    Check("tapping an old quote can't accept the new price", QuoteStatus(await dealer.Get("/matches")) == "sent");
    await meta.Tap(newQuote, "9000000063", 0);
    Check("tapping the current one accepts it", QuoteStatus(await dealer.Get("/matches")) == "accepted" && (await meta.Next("9000000061", "price_accepted")).Values[1] == "₹531");
    await dealer.Post($"/matches/{chat}/book", Booking(8_000, buy: 498.5, sell: 531, buyerDays: 7));
    await dealer.Post($"/matches/{chat}/dispatch", new { });
    await dealer.Post($"/matches/{chat}/delivered", new { });
    await dealer.Post($"/matches/{chat}/payments", Pay("buyer", 1_000_000));
    await dealer.Post($"/matches/{chat}/payments", Pay("supplier", 900_000));
    foreach (var step in new[] { "order_booked", "goods_dispatched", "goods_delivered", "payment_received" }) Check($"the buyer gets {step}", (await meta.Next("9000000063", step)).Values.Length > 0);
    foreach (var step in new[] { "lot_booked", "lot_delivered", "payment_sent" }) Check($"the supplier gets {step}", (await meta.Next("9000000062", step)).Values.Length > 0);
    var toSupplier = string.Join(" ", meta.All("9000000062"));
    Check("no message to the supplier has any amount", !toSupplier.Contains('₹') && !toSupplier.Contains("498") && !toSupplier.Contains("531"));
    Check("no message to the buyer has the buying or asking price", !string.Join(" ", meta.All("9000000063")).Contains("498") && !string.Join(" ", meta.All("9000000063")).Contains("505"));

    var log = (await dealer.Get("/messages")).Json;
    Check("the broker can read everything that was sent", log.GetProperty("connected").GetBoolean() && log.GetProperty("messages").EnumerateArray().Any(m => m.GetProperty("answer").GetString() == "भाव मंज़ूर"));
    Check("suppliers, buyers and other brokers can't", (await farmer.Get("/messages")).Status == HttpStatusCode.Forbidden && (await foods.Get("/messages")).Status == HttpStatusCode.Forbidden && !Plain((await owner.Get("/messages")).Body).Contains("531"));
    await meta.Write("9000000062", "stop");
    Check("STOP turns messages off", !(await farmer.Get("/me")).Json.GetProperty("whatsApp").GetBoolean());
    await meta.Write("9000000062", "START");
    Check("START turns them on again", (await farmer.Get("/me")).Json.GetProperty("whatsApp").GetBoolean());
    await meta.Write("9000000069", $"JOIN {dealerCode}");
    Check("a new person gets the app link and broker code", meta.Replies.Last().Contains("https://example.com/app") && meta.Replies.Last().Contains(dealerCode));
    Check("people who didn't agree get nothing", !meta.All("9000000011").Any() && !meta.All("9000000053").Any());
    Check("the language can be changed", (await farmer.Put("/whatsapp", new { enabled = true, language = "hi", dailyRate = true })).Ok && (await farmer.Get("/me")).Json.GetProperty("language").GetString() == "hi");
    Check("the app's sample messages use the same texts", File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "../../../../api/whatsapp.json")) == File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "../../../../mobile/src/api/whatsapp.json")));

    Section("Reading rates from messages");
    string Heard(string text) => Rates.Read(text) is { } r ? string.Join(" ", r.Select(x => $"{x.Grade.Product}:{x.Grade.Purity:0.#}={x.Price:0.##}")) : "unclear";
    Check("purity and rate", Heard("98 520, 95 505") == "Husk:98=520 Husk:95=505");
    Check("with % and Rs and new lines", Heard("98% Rs 520.50/-\n95% - Rs 505") == "Husk:98=520.5 Husk:95=505");
    Check("Gujarati words and digits", Heard("ભૂસી ૯૮ ૫૨૦, પાવડર ૯૫ ૫૪૦") == "Husk:98=520 Powder:95=540");
    Check("Hindi words and digits", Heard("भूसी ९८ ५२०, दाना १४०") == "Husk:98=520 Seed:=140");
    Check("seed without a purity", Heard("seed 142.50") == "Seed:=142.5");
    foreach (var vague in new[] { "520", "98", "98 520-530", "98 52", "call me at 5" }) Check($"doesn't guess at \"{vague}\"", Heard(vague) == "unclear");

    Section("Daily rate");
    async Task<JsonElement> Desk() => (await dealer.Get("/rates/desk")).Json;
    foreach (var (name, phone) in new[] { ("Asha", "9000000071"), ("Bharat", "9000000072"), ("Chetan", "9000000073") })
        await dealer.Post("/rates/sources", new { name, phone, whatsApp = true, language = "gu" });
    await dealer.Post("/rates/sources", new { name = "Phone Only", whatsApp = false });
    Check("only brokers have a rate desk", (await farmer.Get("/rates/desk")).Status == HttpStatusCode.Forbidden && (await foods.Post("/rates/publish", new { audience = "everyone" })).Status == HttpStatusCode.Forbidden);
    Check("a broker sees only their own sources", !(await owner.Get("/rates/desk")).Body.Contains("Asha"));
    await dealer.Post("/rates/ask", new { });
    Check("sources are asked on WhatsApp", (await meta.Next("9000000071", "rate_ask")).Values.SequenceEqual(["Asha", "Test Person"]));
    Check("and only once a day", (await dealer.Post("/rates/ask", new { })).Json.GetProperty("asked").GetInt32() == 0);
    await meta.Write("9000000071", "98 520, 95 501");
    Check("a source is told what was saved, in Gujarati", meta.Replies.Last().Contains("ભૂસી 98% ₹520") && meta.Replies.Last().Contains("₹501"));
    await meta.Write("9000000072", "૯૮ ૫૨૮");
    await meta.Write("9000000072", "ok 98");
    Check("an unclear reply gets an example back", meta.Replies.Last().Contains("98 520, 95 505"));
    Check("two sources are not enough to publish", (await Desk()).GetProperty("ready").GetArrayLength() == 0 && !(await dealer.Post("/rates/publish", new { audience = "everyone" })).Ok);
    await meta.Write("9000000073", "98 5150");
    Check("a likely typing mistake is held back", (await Desk()).GetProperty("reports").EnumerateArray().Any(r => !r.GetProperty("counted").GetBoolean()) && (await Desk()).GetProperty("ready").GetArrayLength() == 0);
    await meta.Write("9000000073", "98 515");
    var line = (await Desk()).GetProperty("ready")[0];
    Check("three sources give a range and a middle", Number(line, "low") == 515 && Number(line, "middle") == 520 && Number(line, "high") == 528);
    var phoneOnly = (await Desk()).GetProperty("sources").EnumerateArray().Last().GetProperty("id").GetString();
    Check("the broker can enter a rate heard by phone", (await dealer.Post("/rates/reports", new { sourceId = phoneOnly, rates = new[] { new { grade = Husk98, pricePerKg = 524 } } })).Ok && Number((await Desk()).GetProperty("ready")[0], "middle") == 522);
    Check("nobody sees a rate before it is published", (await foods.Get("/rates")).Body == "[]");
    var seedGuess = new[] { new { grade = new { product = "seed" }, pricePerKg = 141.5 } };
    Check("the broker publishes, adding an estimate", (await dealer.Post("/rates/publish", new { audience = "everyone", estimates = seedGuess })).Ok);
    var shown = await foods.Get("/rates");
    Check("buyers see the range", shown.Body.Contains("515") && shown.Body.Contains("528") && shown.Json[0].GetProperty("lines").GetArrayLength() == 2);
    Check("the estimate is marked, and thin grades are left out", shown.Json[0].GetProperty("lines")[1].GetProperty("sources").GetInt32() == 0 && !Plain(shown.Body).Contains("501"));
    Check("no source is named", !shown.Body.Contains("Asha") && !shown.Body.Contains("9000000071") && !(await farmer.Get("/rates")).Body.Contains("Bharat"));
    var sentRate = await meta.Next("9000000063", "daily_rate");
    Check("subscribers get it in their language", sentRate.Values[1] == "भूसी 98% ₹515-528 | दाना ₹141.50 (अनुमान)");
    var before = meta.All("9000000063").Count;
    await dealer.Post("/rates/publish", new { audience = "suppliers", estimates = seedGuess });
    await Task.Delay(1500);
    Check("correcting it doesn't message everyone again", meta.All("9000000063").Count == before);
    Check("a suppliers-only rate is hidden from buyers", (await foods.Get("/rates")).Body == "[]" && (await farmer.Get("/rates")).Body.Contains("515"));
    await meta.Write("9000000062", "ભાવ");
    Check("anyone can ask with RATE", meta.Replies.Last().Contains("₹515-528"));
    await meta.Write("9000000063", "rate");
    Check("and gets only what they may see", !meta.Replies.Last().Contains("515"));
    await meta.Write("9000000071", "STOP");
    Check("STOP works for sources too", !(await Desk()).GetProperty("sources")[0].GetProperty("whatsApp").GetBoolean());
    Check("another broker's people don't see it", (await buyer.Get("/rates")).Body == "[]" && (await owner.Get("/rates")).Body == "[]");

    Section("One company that sells and buys, one number for several companies");
    {
        var trader = await Login("9000000201"); await Register(trader, "broker", ""); await ApproveAll(owner);
        async Task<Reply> AddParty(string role, string number, string company, string gstin) => await trader.Post("/people", new { role, phone = number, name = "Raj", company, city = "Unjha", gstin, whatsApp = false, language = "en", dailyRate = false });
        string IdOf(Reply r) => r.Json.GetProperty("id").GetString()!;
        var gstOne = NextGstin();
        var one = await AddParty("both", "9000000202", "Both Ways", gstOne);
        Check("a company can be added as both", one.Ok && one.Json.GetProperty("role").GetString() == "both");
        Check("the same GST number is refused, even with another mobile number", !(await AddParty("buyer", "9000000203", "Again", gstOne)).Ok);
        var two = await AddParty("supplier", "9000000202", "Second Firm", NextGstin());
        Check("the same mobile number with another GST number is fine", two.Ok);
        Check("a made-up role is refused", !(await AddParty("superadmin", "9000000204", "X", NextGstin())).Ok);
        var itsLot = await trader.Post("/offers", new { supplierId = IdOf(one), grade = Husk98, quantityKg = 1000, askingPricePerKg = 531 });
        var itsNeed = await trader.Post("/inquiries", new { buyerId = IdOf(one), grade = Husk98, quantityKg = 1000 });
        Check("it can sell and buy", itsLot.Ok && itsNeed.Ok);
        var lot2 = await trader.Post("/offers", new { supplierId = IdOf(two), grade = Husk98, quantityKg = 1000, askingPricePerKg = 531 });
        var offered = (await trader.Get($"/inquiries/{IdOf(itsNeed)}/candidates")).Json.EnumerateArray().Select(c => c.GetProperty("offer").GetProperty("id").GetString()).ToList();
        Check("its own lot is not offered to it", offered.SequenceEqual([IdOf(lot2)]));
        Check("and can't be matched to it", !(await trader.Post("/matches", new { offerId = IdOf(itsLot), inquiryId = IdOf(itsNeed), quantityKg = 10, acceptLowerGrade = false })).Ok);
        Check("the other firm's lot can", (await trader.Post("/matches", new { offerId = IdOf(lot2), inquiryId = IdOf(itsNeed), quantityKg = 10, acceptLowerGrade = false })).Ok);
        // One company in several deals at once, on both sides.
        async Task<string> BookOne(Reply l, Reply n, int kg)
        {
            var match = await trader.Post("/matches", new { offerId = IdOf(l), inquiryId = IdOf(n), quantityKg = kg, acceptLowerGrade = false });
            if (!match.Ok) return match.Body;
            await trader.Post($"/matches/{IdOf(match)}/skip-sample", new { });
            var terms = new { kind = "delivery", days = 0 };
            var booked = await trader.Post($"/matches/{IdOf(match)}/book", new { mode = "trader", quantityKg = kg, buyPricePerKg = 500, sellPricePerKg = 510, buyerBrokeragePerKg = 0, supplierBrokeragePerKg = 0, gstPercent = 5, brokerageGstPercent = 0, buyerTerms = terms, supplierTerms = terms });
            return booked.Ok ? "booked" : booked.Body;
        }
        var other = await AddParty("buyer", "9000000205", "Other Buyer", NextGstin());
        var need2 = await trader.Post("/inquiries", new { buyerId = IdOf(other), grade = Husk98, quantityKg = 600 });
        var lot3 = await trader.Post("/offers", new { supplierId = IdOf(two), grade = Husk98, quantityKg = 5000, askingPricePerKg = 531 });
        Check("it sells to one buyer", await BookOne(itsLot, need2, 300) == "booked");
        Check("and again to the same buyer from the same lot", await BookOne(itsLot, need2, 300) == "booked");
        Check("while it buys from another supplier", await BookOne(lot3, itsNeed, 400) == "booked");
        Check("in more than one deal", await BookOne(lot3, itsNeed, 600) == "booked");
        Check("but never more than was asked for", await BookOne(lot3, itsNeed, 1) != "booked");
        Check("a used side can't be taken away", !(await trader.Put($"/people/{IdOf(one)}/role", new { role = "buyer" })).Ok && !(await trader.Put($"/people/{IdOf(one)}/role", new { role = "supplier" })).Ok);
        Check("a supplier can become both", (await trader.Put($"/people/{IdOf(two)}/role", new { role = "both" })).Json.GetProperty("role").GetString() == "both");
        Check("and back, while unused", (await trader.Put($"/people/{IdOf(two)}/role", new { role = "supplier" })).Ok);
        Check("another broker can't change it", (await owner.Put($"/people/{IdOf(two)}/role", new { role = "both" })).Status == HttpStatusCode.NotFound);
        Check("nobody becomes a broker this way", !(await trader.Put($"/people/{IdOf(two)}/role", new { role = "broker" })).Ok);

        var person = await Login("9000000202");
        var both = (await person.Get("/me")).Json;
        Check("logging in shows both companies", both.GetProperty("companies").GetArrayLength() == 2 && both.GetProperty("company").GetString() == "Both Ways");
        Check("sells and buys in the app", (await person.Get("/offers")).Json.GetArrayLength() == 1 && (await person.Get("/inquiries")).Json.GetArrayLength() == 1);
        person.Company = IdOf(two);
        Check("switching shows the other company's own lot", (await person.Get("/me")).Json.GetProperty("company").GetString() == "Second Firm" && (await person.Get("/offers")).Body is var shownLots && shownLots.Contains(IdOf(lot2)) && !shownLots.Contains(IdOf(itsLot)));
        Check("which is only a supplier", (await person.Get("/inquiries")).Status == HttpStatusCode.Forbidden);
        var stranger = await Login("9000000011");
        stranger.Company = IdOf(two);
        Check("nobody can switch to a company of another number", (await stranger.Get("/me")).Json.GetProperty("phone").GetString() == "9000000011" && !(await stranger.Get("/offers")).Body.Contains(IdOf(lot2)));
        var ownNumber = await AddParty("supplier", OwnerPhone, "Owner's Mill", NextGstin());
        Check("adding a company with the owner's number doesn't change the owner's login", ownNumber.Ok && (await owner.Get("/admin")).Ok && (await owner.Get("/me")).Json.GetProperty("company").GetString() != "Owner's Mill");
    }

    Section("Correcting what was entered");
    {
        var trader = await Login("9000000301"); await Register(trader, "broker", ""); await ApproveAll(owner);
        string IdOf(Reply r) => r.Json.GetProperty("id").GetString()!;
        object Details(string company, string gstin, string number, string name = "Raj") => new { role = "both", phone = number, name, company, city = "Unjha", gstin, whatsApp = false, language = "en", dailyRate = false };
        string oldGst = NextGstin(), newGst = NextGstin(), takenGst = NextGstin();
        var firm = await trader.Post("/people", Details("Old Name", oldGst, "9000000302"));
        var second = await trader.Post("/people", Details("Second", takenGst, "9000000303"));
        var goods = await trader.Post("/offers", new { supplierId = IdOf(firm), grade = Husk98, quantityKg = 1000, askingPricePerKg = 531 });
        var wish = await trader.Post("/inquiries", new { buyerId = IdOf(second), grade = Husk98, quantityKg = 1000, note = "Only the light colour" });
        Check("an instruction is kept", wish.Json.GetProperty("note").GetString() == "Only the light colour");
        var edited = await trader.Put($"/people/{IdOf(firm)}", Details("Old Naame", oldGst, "9000000304", "New Contact"));
        Check("a mistake, contact and number can be corrected", edited.Ok && edited.Json.GetProperty("phone").GetString() == "9000000304" && edited.Json.GetProperty("name").GetString() == "New Contact");
        Check("without deals nothing old is kept", edited.Json.GetProperty("earlier").GetArrayLength() == 0);
        Check("the old number no longer opens the company", (await (await Login("9000000302")).Get("/me")).Json.GetProperty("status").GetString() == "new");
        Check("the new number does", (await (await Login("9000000304")).Get("/me")).Json.GetProperty("company").GetString() == "Old Naame");
        Check("another party's GST number is refused", !(await trader.Put($"/people/{IdOf(firm)}", Details("Old Name", takenGst, "9000000304"))).Ok);
        Check("a wrong GST number is refused", !(await trader.Put($"/people/{IdOf(firm)}", Details("Old Name", "24ABCDE1234F1Z5", "9000000304"))).Ok);
        Check("another broker can't edit or delete them", (await owner.Put($"/people/{IdOf(firm)}", Details("Stolen", newGst, "9000000304"))).Status == HttpStatusCode.NotFound && (await owner.Delete($"/people/{IdOf(second)}")).Status == HttpStatusCode.NotFound);
        Check("they can't edit themselves into someone else's book", !(await (await Login("9000000304")).Put($"/people/{IdOf(second)}", Details("X", newGst, "9000000304"))).Ok);

        object LotOf(int kg, double price, object? grade = null) => new { grade = grade ?? Husk98, quantityKg = kg, askingPricePerKg = price, note = "Light colour" };
        Check("a lot can be corrected", (await trader.Put($"/offers/{IdOf(goods)}", LotOf(2000, 540.5, new { product = "chit" }))).Ok);
        await trader.Put($"/offers/{IdOf(goods)}", LotOf(2000, 540.5));
        var pair = await trader.Post("/matches", new { offerId = IdOf(goods), inquiryId = IdOf(wish), quantityKg = 600, acceptLowerGrade = false });
        Check("the type is fixed once matched", !(await trader.Put($"/offers/{IdOf(goods)}", LotOf(2000, 540.5, new { product = "seed" }))).Ok && !(await trader.Put($"/inquiries/{IdOf(wish)}", new { grade = new { product = "seed" }, quantityKg = 1000 })).Ok);
        await trader.Post($"/matches/{IdOf(pair)}/skip-sample", new { });
        var onDelivery = new { kind = "delivery", days = 0 };
        await trader.Post($"/matches/{IdOf(pair)}/book", new { mode = "trader", quantityKg = 600, buyPricePerKg = 500, sellPricePerKg = 510, buyerBrokeragePerKg = 0, supplierBrokeragePerKg = 0, gstPercent = 5, brokerageGstPercent = 0, buyerTerms = onDelivery, supplierTerms = onDelivery });
        Check("never below what is booked", !(await trader.Put($"/offers/{IdOf(goods)}", LotOf(599, 540))).Ok && !(await trader.Put($"/inquiries/{IdOf(wish)}", new { grade = Husk98, quantityKg = 599 })).Ok);
        Check("down to what is booked is fine", (await trader.Put($"/offers/{IdOf(goods)}", LotOf(600, 999))).Ok);
        Check("the booked deal keeps its price", (await trader.Get("/matches")).Json[0].GetProperty("deal").GetProperty("buyPricePerKg").GetDecimal() == 500);
        var changed = await trader.Put($"/people/{IdOf(firm)}", Details("New Certificate Name", newGst, "9000000304"));
        Check("after a deal, the old name and GST number stay on record", changed.Json.GetProperty("earlier")[0].GetProperty("company").GetString() == "Old Naame" && changed.Json.GetProperty("earlier")[0].GetProperty("gstin").GetString() == oldGst);
        Check("and the deal shows the new name", (await trader.Get("/matches")).Json[0].GetProperty("supplierCompany").GetString() == "New Certificate Name");
        Check("a party with entries can't be deleted", (await trader.Delete($"/people/{IdOf(firm)}")).Status == HttpStatusCode.Conflict);
        var unused = await trader.Post("/people", Details("Unused", NextGstin(), "9000000305"));
        Check("an unused one can", (await trader.Delete($"/people/{IdOf(unused)}")).Ok && !(await trader.Get("/people")).Body.Contains("Unused"));
        await trader.Post($"/offers/{IdOf(goods)}/close", new { });
        Check("a closed lot can't be edited", !(await trader.Put($"/offers/{IdOf(goods)}", LotOf(700, 540))).Ok);
        var bargain = IdOf(await trader.Post("/offers", new { supplierId = IdOf(firm), grade = Husk98, quantityKg = 1000, askingPricePerKg = 145 }));
        foreach (var price in new[] { 142, 142.0, 141.5 }) await trader.Put($"/offers/{bargain}", LotOf(1000, price));
        await trader.Put($"/offers/{bargain}", LotOf(1000, -1));
        var moves = (await trader.Get($"/price-history/{bargain}")).Json;
        Check("every price a supplier asked is kept", moves.GetArrayLength() == 2 && moves[0].GetProperty("from").GetDecimal() == 145 && moves[0].GetProperty("to").GetDecimal() == 142 && moves[1].GetProperty("to").GetDecimal() == 141.5m && moves[0].GetProperty("field").GetString() == "askingPricePerKg" && moves[0].GetProperty("by").GetString() == (await trader.Get("/me")).Json.GetProperty("name").GetString());
        var offered = IdOf(await trader.Post("/inquiries", new { buyerId = IdOf(second), grade = Husk98, quantityKg = 1000, buyerPricePerKg = 777.25 }));
        await trader.Put($"/inquiries/{offered}", new { grade = Husk98, quantityKg = 1000, buyerPricePerKg = 778.5 });
        Check("and every price a buyer offered", (await trader.Get($"/price-history/{offered}")).Body.Contains("777.25") && (await trader.Get("/inquiries")).Body.Contains("778.5"));
        var theirs = await Login("9000000303");
        Check("the buyer never sees it", !(await theirs.Get("/inquiries")).Body.Contains("rice", StringComparison.OrdinalIgnoreCase) && (await theirs.Get($"/price-history/{offered}")).Status == HttpStatusCode.Forbidden);
        Check("and can't enter one", (await theirs.Post("/inquiries", new { grade = Husk98, quantityKg = 5, buyerPricePerKg = 1.23 })).Ok && !(await trader.Get("/inquiries")).Body.Contains("1.23"));
        Check("another broker sees no price history", (await owner.Get($"/price-history/{bargain}")).Body == "[]");
        Check("a wrong price is refused", !(await trader.Put($"/inquiries/{offered}", new { grade = Husk98, quantityKg = 1000, buyerPricePerKg = -5 })).Ok);
        var past = database is null ? JsonSerializer.Deserialize<Data>(File.ReadAllText(Path.Combine(folder, "store.json")), Store.Json)! : ReadDatabase();
        Check("every step of a deal is kept", new[] { "Status", "Deal.SellPricePerKg", "Deal.BookedOn" }.All(f => past.Changes.Exists(c => c.RecordId.ToString() == IdOf(pair) && c.Field == f)));
        Check("details over 500 characters are refused", !(await trader.Post("/inquiries", new { buyerId = IdOf(second), grade = Husk98, quantityKg = 1, note = new string('x', 501) })).Ok);
    }

    Section("Two prices while bargaining");
    {
        var middle = await Login("9000000401"); await Register(middle, "broker", ""); await ApproveAll(owner);
        string IdOf(Reply r) => r.Json.GetProperty("id").GetString()!;
        async Task<string> AddOne(string role, string number) => IdOf(await middle.Post("/people", new { role, phone = number, name = "Raj", company = "Firm " + number[^3..], city = "Unjha", gstin = NextGstin(), whatsApp = false, language = "en", dailyRate = false }));
        var (seller, taker, taker2) = (await AddOne("supplier", "9000000402"), await AddOne("buyer", "9000000403"), await AddOne("buyer", "9000000404"));
        var goods = IdOf(await middle.Post("/offers", new { supplierId = seller, grade = Husk98, quantityKg = 1000, askingPricePerKg = 507 }));
        var wish = IdOf(await middle.Post("/inquiries", new { buyerId = taker, grade = Husk98, quantityKg = 600 }));
        var wish2 = IdOf(await middle.Post("/inquiries", new { buyerId = taker2, grade = new { product = "husk", purity = 99 }, quantityKg = 600 }));
        var takers = (await middle.Get($"/offers/{goods}/buyers")).Json.EnumerateArray().ToList();
        Check("a lot finds its buyers, those that fit first", takers.Count == 2 && takers[0].GetProperty("inquiry").GetProperty("id").GetString() == wish && takers[0].GetProperty("fits").GetBoolean() && !takers[1].GetProperty("fits").GetBoolean());
        Check("nobody else can ask for them", (await owner.Get($"/offers/{goods}/buyers")).Status == HttpStatusCode.NotFound && (await (await Login("9000000402")).Get($"/offers/{goods}/buyers")).Status == HttpStatusCode.Forbidden);
        Check("a wrong price is refused", !(await middle.Post("/matches", new { offerId = goods, inquiryId = wish, quantityKg = 600, acceptLowerGrade = false, buyPricePerKg = -1 })).Ok);
        var talk = await middle.Post("/matches", new { offerId = goods, inquiryId = wish, quantityKg = 600, acceptLowerGrade = false, buyPricePerKg = 507 });
        Check("a match can start with one price", talk.Ok && talk.Json.GetProperty("buyPricePerKg").GetDecimal() == 507 && talk.Json.GetProperty("sellPricePerKg").ValueKind == JsonValueKind.Null);
        object Prices(int kg, object? buy, object? sell) => new { quantityKg = kg, buyPricePerKg = buy, sellPricePerKg = sell };
        Check("both prices change while bargaining", (await middle.Put($"/matches/{IdOf(talk)}/prices", Prices(500, 503.5, 538.25))).Json.GetProperty("sellPricePerKg").GetDecimal() == 538.25m);
        Check("not above what is free or needed", !(await middle.Put($"/matches/{IdOf(talk)}/prices", Prices(601, 503.5, 538.25))).Ok);
        Check("another broker can't touch them", (await owner.Put($"/matches/{IdOf(talk)}/prices", Prices(500, 1, 2))).Status == HttpStatusCode.NotFound);
        var (sellerApp, takerApp) = (await Login("9000000402"), await Login("9000000403"));
        async Task<bool> Leaks(Client c, params string[] secrets)
        {
            var seen = "";
            foreach (var path in new[] { "/me", "/offers", "/inquiries", "/matches", "/samples", "/my-sales", "/messages", "/market" }) seen += (await c.Get(path)).Body;
            return secrets.Any(Plain(seen).Contains);
        }
        Check("neither side sees a price while you bargain", !await Leaks(sellerApp, "503.5", "538.25") && !await Leaks(takerApp, "503.5", "538.25", "507"));
        var term = new { kind = "delivery", days = 0 };
        var locked = await middle.Post($"/matches/{IdOf(talk)}/book", new { mode = "trader", quantityKg = 500, buyPricePerKg = 503.5, sellPricePerKg = 538.25, buyerBrokeragePerKg = 0, supplierBrokeragePerKg = 0, gstPercent = 5, brokerageGstPercent = 0, buyerTerms = term, supplierTerms = term });
        Check("a deal can be locked without a sample", locked.Ok && locked.Json.GetProperty("deal").GetProperty("earning").GetDecimal() == 17375m);
        Check("neither side sees them after it is locked", !await Leaks(sellerApp, "503.5", "538.25", "17375") && !await Leaks(takerApp, "503.5", "538.25", "17375", "507"));
        Check("a locked deal can't change", !(await middle.Put($"/matches/{IdOf(talk)}/prices", Prices(500, 1, 2))).Ok && (await middle.Get("/matches")).Json[0].GetProperty("deal").GetProperty("buyPricePerKg").GetDecimal() == 503.5m);
        Check("and can't be locked twice", !(await middle.Post($"/matches/{IdOf(talk)}/book", new { mode = "trader", quantityKg = 100, buyPricePerKg = 1, sellPricePerKg = 2, gstPercent = 5, buyerTerms = term, supplierTerms = term })).Ok);
    }

    Section("Supply and demand without a party");
    var agent = await Login("9000000501"); await Register(agent, "broker", ""); await ApproveAll(owner);
    {
        async Task<string> AddOne(string role, string number) => Id(await agent.Post("/people", new { role, phone = number, name = "Raj", company = "Agent firm " + number[^3..], city = "Unjha", gstin = NextGstin(), whatsApp = true, language = "en", dailyRate = false }));
        var (seller, taker, twoSided) = (await AddOne("supplier", "9000000502"), await AddOne("buyer", "9000000503"), await AddOne("both", "9000000504"));
        var goods = await agent.Post("/offers", new { grade = Husk98, quantityKg = 1000, askingPricePerKg = 507.5, contactName = " Lead Ramesh " });
        var wish = await agent.Post("/inquiries", new { grade = Husk98, quantityKg = 1000, buyerPricePerKg = 541.5, contactName = "Lead Suresh" });
        foreach (var name in new[] { null, "", "   ", new string('x', 101) })
            Check($"a lead contact of {name?.Length.ToString() ?? "no"} letters is refused without a company", !(await agent.Post("/offers", new { grade = Husk98, quantityKg = 1, askingPricePerKg = 1, contactName = name })).Ok && !(await agent.Post("/inquiries", new { grade = Husk98, quantityKg = 1, contactName = name })).Ok);
        Check("the lead contact names both", goods.Json.GetProperty("contactName").GetString() == "Lead Ramesh" && wish.Json.GetProperty("contactName").GetString() == "Lead Suresh");
        Check("a broker adds both without a company", goods.Ok && wish.Ok && goods.Json.GetProperty("supplierCompany").ValueKind == JsonValueKind.Null && goods.Json.GetProperty("supplierId").ValueKind == JsonValueKind.Null && wish.Json.GetProperty("buyerCompany").ValueKind == JsonValueKind.Null);
        Check("a party that isn't theirs is still refused", !(await agent.Post("/offers", new { supplierId = Guid.NewGuid(), grade = Husk98, quantityKg = 1, askingPricePerKg = 1 })).Ok && !(await agent.Post("/inquiries", new { buyerId = seller, grade = Husk98, quantityKg = 1 })).Ok);
        Check("the price stays compulsory for supply", !(await agent.Post("/offers", new { grade = Husk98, quantityKg = 1000, contactName = "Lead X" })).Ok);
        Check("both count in the market", (await agent.Get("/market")).Json.GetProperty("supplyKg").GetInt32() == 1000);
        Check("two unnamed sides are not taken for one company", (await agent.Get($"/offers/{Id(goods)}/buyers")).Json.GetArrayLength() == 1);
        var talk = await agent.Post("/matches", new { offerId = Id(goods), inquiryId = Id(wish), quantityKg = 1000, acceptLowerGrade = false, buyPricePerKg = 507.5, sellPricePerKg = 540.5 });
        Check("they can be matched and bargained over", talk.Ok && talk.Json.GetProperty("supplierCompany").ValueKind == JsonValueKind.Null && (await agent.Put($"/matches/{Id(talk)}/prices", new { quantityKg = 1000, buyPricePerKg = 506.5, sellPricePerKg = 540.5 })).Ok);
        Check("the match shows both lead contacts", talk.Json.GetProperty("supplierContact").GetString() == "Lead Ramesh" && talk.Json.GetProperty("buyerContact").GetString() == "Lead Suresh");
        Check("the lead contact can be corrected, but not emptied", (await agent.Put($"/offers/{Id(goods)}", new { grade = Husk98, quantityKg = 1000, askingPricePerKg = 507.5, contactName = "Lead Ramesh P" })).Json.GetProperty("contactName").GetString() == "Lead Ramesh P" && !(await agent.Put($"/offers/{Id(goods)}", new { grade = Husk98, quantityKg = 1000, askingPricePerKg = 507.5 })).Ok && !(await agent.Put($"/inquiries/{Id(wish)}", new { grade = Husk98, quantityKg = 1000, contactName = " " })).Ok);
        Check("a sample can be asked for, with nobody to tell", (await agent.Post($"/offers/{Id(goods)}/sample", new { })).Ok);
        Check("lists open", (await agent.Get("/offers")).Ok && (await agent.Get("/inquiries")).Ok && (await agent.Get("/matches")).Ok && (await agent.Get("/samples")).Ok && (await agent.Get("/money")).Ok && (await owner.Get("/admin")).Ok);
        Check("no quote without a buyer", (await agent.Post($"/matches/{Id(talk)}/quote", new { pricePerKg = 540.5, brokeragePerKg = 0, validHours = 24 })).Body.Contains("Add the buyer"));
        var refused = await agent.Post($"/matches/{Id(talk)}/book", Booking(1000, buy: 506.5, sell: 540.5));
        Check("no deal without a supplier", !refused.Ok && refused.Body.Contains("Add the supplier"));
        object Named(string? who) => new { partyId = who };
        string LotAt() => $"/offers/{Id(goods)}/supplier";
        string NeedAt() => $"/inquiries/{Id(wish)}/buyer";
        Check("naming needs someone", !(await agent.Put(LotAt(), Named(null))).Ok && !(await agent.Put(LotAt(), Named(Guid.NewGuid().ToString()))).Ok);
        Check("with the right role", !(await agent.Put(LotAt(), Named(taker))).Ok && !(await agent.Put(NeedAt(), Named(seller))).Ok);
        var (sellerApp, takerApp) = (await Login("9000000502"), await Login("9000000503"));
        Check("only their own broker can do it", (await owner.Put(LotAt(), Named(seller))).Status == HttpStatusCode.NotFound && (await sellerApp.Put(LotAt(), Named(seller))).Status == HttpStatusCode.Forbidden && (await takerApp.Put(NeedAt(), Named(taker))).Status == HttpStatusCode.Forbidden && (await anyone.Put(LotAt(), Named(seller))).Status == HttpStatusCode.Unauthorized);
        Check("nobody sees it before that", (await sellerApp.Get("/offers")).Body == "[]" && (await takerApp.Get("/inquiries")).Body == "[]");
        Check("the supplier is named", (await agent.Put(LotAt(), Named(seller))).Json.GetProperty("supplierCompany").GetString() == "Agent firm 502");
        Check("and told, as for any lot", (await meta.Next("9000000502", "supply_noted")).Values.Length > 0);
        Check("once named it stays", (await agent.Put(LotAt(), Named(twoSided))).Status == HttpStatusCode.Conflict);
        Check("no deal without a buyer", (await agent.Post($"/matches/{Id(talk)}/book", Booking(1000, buy: 506.5, sell: 540.5))).Body.Contains("Add the buyer"));
        Check("the buyer is named", (await agent.Put(NeedAt(), Named(taker))).Ok && (await meta.Next("9000000503", "demand_noted")).Values.Length > 0);
        var (sellerSees, takerSees) = ("", "");
        foreach (var path in new[] { "/me", "/offers", "/inquiries", "/matches", "/samples", "/my-sales", "/market" }) { sellerSees += (await sellerApp.Get(path)).Body; takerSees += (await takerApp.Get(path)).Body; }
        Check("neither side ever sees who it came through", !sellerSees.Contains("Lead ") && !takerSees.Contains("Lead ") && !(sellerSees + takerSees).Contains("contactName", StringComparison.OrdinalIgnoreCase) && !meta.All("9000000502").Concat(meta.All("9000000503")).Any(v => v.Contains("Lead ")));
        Check("each now sees only their own side", sellerSees.Contains("507.5") && !Plain(sellerSees).Contains("506.5") && !Plain(sellerSees).Contains("54") && !sellerSees.Contains("503") && !takerSees.Contains("firm 502") && new[] { "507.5", "506.5", "540.5", "541.5" }.All(x => !Plain(takerSees).Contains(x)));
        var locked = await agent.Post($"/matches/{Id(talk)}/book", Booking(1000, buy: 506.5, sell: 540.5));
        Check("then the deal is locked", locked.Ok && locked.Json.GetProperty("supplierCompany").GetString() == "Agent firm 502" && locked.Json.GetProperty("buyerCompany").GetString() == "Agent firm 503" && locked.Json.GetProperty("supplierContact").GetString() == "Lead Ramesh P");
        var past = database is null ? JsonSerializer.Deserialize<Data>(File.ReadAllText(Path.Combine(folder, "store.json")), Store.Json)! : ReadDatabase();
        Check("naming is kept in the history", past.Changes.Exists(c => c.RecordId.ToString() == Id(goods) && c.Field == "SupplierId") && past.Changes.Exists(c => c.RecordId.ToString() == Id(wish) && c.Field == "BuyerId") && past.Changes.Exists(c => c.RecordId.ToString() == Id(goods) && c.Field == "ContactName"));
        // One company on both sides, named later.
        var hers = await agent.Post("/offers", new { supplierId = twoSided, grade = Husk98, quantityKg = 500, askingPricePerKg = 500 });
        var open = await agent.Post("/inquiries", new { grade = Husk98, quantityKg = 500, contactName = "Lead Y" });
        await agent.Post("/matches", new { offerId = Id(hers), inquiryId = Id(open), quantityKg = 500, acceptLowerGrade = false });
        Check("a company can't become its own buyer", !(await agent.Put($"/inquiries/{Id(open)}/buyer", Named(twoSided))).Ok && (await agent.Put($"/inquiries/{Id(open)}/buyer", Named(taker))).Ok);
        var shut = await agent.Post("/offers", new { grade = Husk98, quantityKg = 10, askingPricePerKg = 500, contactName = "Lead Z" });
        await agent.Post($"/offers/{Id(shut)}/close", new { });
        Check("a closed lot can't be named", (await agent.Put($"/offers/{Id(shut)}/supplier", Named(seller))).Status == HttpStatusCode.NotFound);
        await sellerApp.Post("/offers", new { grade = Husk98, quantityKg = 77, askingPricePerKg = 500, contactName = "Lead own" });
        Check("a supplier's own lot is always theirs", (await agent.Get("/offers")).Json.EnumerateArray().Any(o => o.GetProperty("quantityKg").GetInt32() == 77 && o.GetProperty("supplierId").GetString() == seller && o.GetProperty("contactName").ValueKind == JsonValueKind.Null));
    }

    Section("Deleting an account");
    Check("not while a deal is unfinished", !(await foods.Delete("/me")).Ok && (await foods.Get("/me")).Body.Contains("approved"));
    Check("not while others depend on it", !(await owner.Delete("/me")).Ok && !(await dealer.Delete("/me")).Ok);
    Check("otherwise it works", (await shop2.Delete("/me")).Ok && (await shop2.Get("/me")).Status == HttpStatusCode.Unauthorized);
    Check("the number starts fresh afterwards", (await (await Login("9000000054")).Get("/me")).Json.GetProperty("status").GetString() == "new");
    Check("the broker no longer sees them", !(await boss.Get("/people")).Body.Contains("9000000054"));

    Section("Restart");
    var offersBefore = (await dealer.Get("/offers")).Body;
    var (dealsBefore, ratesBefore, peopleBefore) = ((await dealer.Get("/matches")).Body, (await farmer.Get("/rates")).Body, (await owner.Get("/people")).Body);
    var unnamedBefore = (await agent.Get("/offers")).Body;
    server.Kill();
    server.WaitForExit();
    server = StartServer();
    await Ready();
    Check("the certificate survives a restart", offersBefore.Contains("SecretMaker") && System.Text.Json.Nodes.JsonNode.DeepEquals(System.Text.Json.Nodes.JsonNode.Parse((await dealer.Get("/offers")).Body), System.Text.Json.Nodes.JsonNode.Parse(offersBefore)) && (await dealer.Get("/me")).Body.Contains("Dealer & Co"));
    Check("everyone is still logged in and every record is the same", (await dealer.Get("/matches")).Body == dealsBefore && (await farmer.Get("/rates")).Body == ratesBefore && (await owner.Get("/people")).Body == peopleBefore);
    Check("lots without a supplier too", unnamedBefore.Contains("\"supplierId\":null") && (await agent.Get("/offers")).Body == unnamedBefore);
    await buyer.Post("/auth/signout", new { });
    Check("signing out ends the session", (await buyer.Get("/me")).Status == HttpStatusCode.Unauthorized);

    Section("Payment reminders");
    var copy = new Store(new CopyInMemory(database is null ? new FileStorage(Path.Combine(folder, "store.json")).Load() : ReadDatabase()));
    int Reminded(int daysFromToday, string template)
    {
        var before = copy.Messages.Count;
        copy.Write(s => { Notify.Remind(s, india.AddDays(daysFromToday)); return true; });
        return copy.Messages.Skip(before).Count(m => m.Template == template && (m.Phone is "9000000063" or "9000000061"));
    }
    Check("nothing two days early", Reminded(5, "payment_due_amount") == 0);
    Check("the day before", Reminded(6, "payment_due_amount") == 1);
    Check("on the day", Reminded(7, "payment_due_amount") == 1);
    Check("not every day after that", Reminded(8, "payment_due_amount") == 0);
    Check("every third day while late", Reminded(10, "payment_due_amount") == 1);
    Check("the broker is reminded to pay the supplier", Reminded(0, "pay_supplier") == 1);

    Section("When saving fails");
    var fragile = new CopyInMemory(new Data()) { Fails = true };
    var shaky = new Store(fragile);
    var threw = false;
    try { shaky.Write(x => { x.Sessions.Add(new Session { Phone = "1", TokenHash = "1", ExpiresAt = DateTimeOffset.UtcNow }); return true; }); } catch (IOException) { threw = true; }
    Check("the change is undone in memory too", threw && shaky.Sessions.Count == 0);
    Section("Partners, admin and history");
    Check("only the super admin opens admin", (await owner.Get("/admin")).Ok && (await supplier.Get("/admin")).Status == HttpStatusCode.Forbidden && (await boss.Get("/admin")).Status == HttpStatusCode.Forbidden);
    Check("the usual brokerage starts at 1", (await owner.Get("/me")).Json.GetProperty("brokeragePerKg").GetDecimal() == 1);
    Check("another broker can't add a partner", (await boss.Post("/admin/partners", new { phone = "9000000091", name = "X" })).Status == HttpStatusCode.Forbidden);
    var addedPartner = await owner.Post("/admin/partners", new { phone = "9000000091", name = "Partner One" });
    Check("the super admin adds a partner", addedPartner.Ok);
    Check("the same number can't be added twice", (await owner.Post("/admin/partners", new { phone = "9000000091", name = "Again" })).Status == HttpStatusCode.Conflict);
    var partner = await Login("9000000091");
    var partnerMe = (await partner.Get("/me")).Json;
    Check("a partner needs no approval and works as the business", partnerMe.GetProperty("status").GetString() == "approved" && partnerMe.GetProperty("name").GetString() == "Partner One" && partnerMe.GetProperty("brokerCode").GetString() == "ISAB01");
    foreach (var path in new[] { "/offers", "/inquiries", "/people", "/matches", "/samples", "/money", "/messages", "/rates/desk" })
        Check($"a partner sees the same {path} as the owner", (await partner.Get(path)).Ok && (await partner.Get(path)).Body == (await owner.Get(path)).Body);
    Check("partners are not listed among customers", !(await owner.Get("/people")).Body.Contains("Partner One"));
    var newcomer = await Login("9000000092");
    await Register(newcomer, "supplier", "ISAB01");
    await ApproveAll(partner);
    Check("a partner can approve a supplier", (await newcomer.Get("/me")).Body.Contains("\"status\":\"approved\""));
    var newBroker = await Login("9000000093");
    await Register(newBroker, "broker", "");
    await ApproveAll(partner);
    var newBrokerMe = (await newBroker.Get("/me")).Json;
    Check("a partner can approve a broker", newBrokerMe.GetProperty("status").GetString() == "approved");
    Check("a broker starts free, with their own code and empty book", newBrokerMe.GetProperty("brokerCode").GetString() != "ISAB01" && (await newBroker.Get("/people")).Body == "[]" && (await newBroker.Get("/offers")).Body == "[]");
    foreach (var (method, path, body) in new (string, string, object)[] { ("GET", "/admin", ""), ("PUT", "/admin/settings", new { brokeragePerKg = 9 }), ("POST", "/admin/partners", new { phone = "9000000094", name = "Friend" }) })
        Check($"a partner is refused {method} {path}", (method == "GET" ? await partner.Get(path) : method == "PUT" ? await partner.Put(path, body) : await partner.Post(path, body)).Status == HttpStatusCode.Forbidden);
    var party = (await owner.Get("/people")).Json.EnumerateArray().First(p => p.GetProperty("phone").GetString() == "9000000092").GetProperty("id").GetString();
    Check("a partner can't block anyone", (await partner.Post($"/admin/users/{party}/block", new { blocked = true })).Status == HttpStatusCode.Forbidden);
    var everyone = (await owner.Get("/admin")).Json.GetProperty("users");
    var foreign = everyone.EnumerateArray().First(u => u.GetProperty("person").GetProperty("phone").GetString() == "9000000052");
    Check("admin lists every broker's customers, with whose they are", foreign.GetProperty("broker").GetString() != "" && everyone.EnumerateArray().Any(u => u.GetProperty("person").GetProperty("role").GetString() == "broker"));
    Check("but no price, quantity or deal", !everyone.GetRawText().Contains("price", StringComparison.OrdinalIgnoreCase) && !everyone.GetRawText().Contains("quantity", StringComparison.OrdinalIgnoreCase));
    var foreignId = foreign.GetProperty("person").GetProperty("id").GetString();
    Check("and can block and unblock any of them", (await owner.Post($"/admin/users/{foreignId}/block", new { blocked = true })).Ok && (await mill.Get("/offers")).Status == HttpStatusCode.Unauthorized && (await owner.Post($"/admin/users/{foreignId}/block", new { blocked = false })).Ok);
    Check("a broker can't block another broker's customer", (await newBroker.Post($"/admin/users/{foreignId}/block", new { blocked = true })).Status == HttpStatusCode.Forbidden);
    Check("an unknown account can't be blocked", (await owner.Post($"/admin/users/{Guid.NewGuid()}/block", new { blocked = true })).Status == HttpStatusCode.NotFound);

    Check("the usual brokerage can be changed", (await owner.Put("/admin/settings", new { brokeragePerKg = 1.5 })).Ok && (await newBroker.Get("/me")).Json.GetProperty("brokeragePerKg").GetDecimal() == 1.5m);
    Check("a senseless brokerage is refused", !(await owner.Put("/admin/settings", new { brokeragePerKg = -1 })).Ok);
    Check("a broker can set their own", (await newBroker.Put("/settings", new { brokeragePerKg = 2 })).Ok && (await newBroker.Get("/me")).Json.GetProperty("brokeragePerKg").GetDecimal() == 2 && (await owner.Get("/me")).Json.GetProperty("brokeragePerKg").GetDecimal() == 1.5m);

    Check("blocking ends their session at once", (await owner.Post($"/admin/users/{party}/block", new { blocked = true })).Ok && (await newcomer.Get("/offers")).Status == HttpStatusCode.Unauthorized);
    var back = await Login("9000000092");
    Check("a blocked person can log in only to see that", (await back.Get("/me")).Body.Contains("\"status\":\"blocked\"") && (await back.Get("/offers")).Status == HttpStatusCode.Forbidden && !(await Register(back, "buyer", "ISAB01")).Ok);
    Check("and can be unblocked", (await owner.Post($"/admin/users/{party}/block", new { blocked = false })).Ok && (await back.Get("/offers")).Ok);

    var lot = await partner.Post("/offers", new { supplierId = party, grade = Husk98, quantityKg = 4_321, askingPricePerKg = 505 });
    await partner.Put($"/offers/{Id(lot)}/negotiated-price", new { pricePerKg = 499 });
    await partner.Put($"/offers/{Id(lot)}/negotiated-price", new { pricePerKg = 0 });
    var history = (await owner.Get("/admin")).Json.GetProperty("log").EnumerateArray().Select(l => $"{l.GetProperty("who").GetString()}|{l.GetProperty("action").GetString()}|{l.GetProperty("detail").GetString()}").ToList();
    Check("history names the partner, not the owner", history.Exists(l => l.StartsWith("Partner One|Added supply|") && l.Contains("4321 kg")));
    Check("history keeps the old price and the new", history.Exists(l => l.StartsWith("Partner One|Changed the negotiated price|") && l.Contains("from none to ₹499")));
    Check("a refused change is not written down", history.Count(l => l.Contains("4321 kg") && l.Contains("negotiated price")) == 1);
    Check("history shows the brokerage change", history.Exists(l => l.Contains("from ₹1 to ₹1.5 per kg")));
    Check("another broker's changes stay private", !history.Exists(l => l.Contains("brokerage ₹2")));

    Check("a removed partner is out at once", (await owner.Delete($"/admin/partners/{Id(addedPartner)}")).Ok && (await partner.Get("/offers")).Status == HttpStatusCode.Unauthorized);
    Check("and is a stranger on the next login", (await (await Login("9000000091")).Get("/me")).Body.Contains("\"status\":\"new\""));

    if (database is not null)
    {
        await using var source = NpgsqlDataSource.Create(database);
        async Task<bool> Refused(string sql) { try { await using var c = source.CreateCommand(sql); await c.ExecuteNonQueryAsync(); return false; } catch (PostgresException e) { return e.SqlState == "23505"; } }
        Check("the database itself refuses a second account on one number", await Refused("insert into users (id, data) select 'x', data || '{\"Gstin\":\"\",\"BrokerCode\":null}' from users where data->>'Phone' = '9999900001'"));
        _ = new PostgresStorage(database, () => { });
        var refusedSave = (await owner.Post("/rates/sources", new { name = "Too late", whatsApp = false })).Status == HttpStatusCode.InternalServerError;
        Check("an old copy of the server can't save once a new one starts, and stops", refusedSave && server.WaitForExit(10_000));
    }

    Data ReadDatabase()
    {
        using var source = NpgsqlDataSource.Create(database!);
        var data = new Data();
        void Fill<T>(string table, List<T> list) { using var rows = source.CreateCommand($"select data::text from {table} order by seq").ExecuteReader(); while (rows.Read()) list.Add(JsonSerializer.Deserialize<T>(rows.GetString(0), Store.Json)!); }
        Fill("users", data.Users); Fill("offers", data.Offers); Fill("inquiries", data.Inquiries); Fill("matches", data.Matches); Fill("messages", data.Messages); Fill("changes", data.Changes);
        return data;
    }

    async Task<string> Code(string phone) => (await anyone.Post("/auth/otp", new { phone })).Json.GetProperty("devCode").GetString()!;
    async Task<Client> Login(string phone)
    {
        var reply = await anyone.Post("/auth/verify", new { phone, code = await Code(phone) });
        return new Client(reply.Json.GetProperty("token").GetString());
    }
}
finally
{
    if (!server.HasExited) server.Kill();
    server.WaitForExit();
    Directory.Delete(folder, true);
}
Console.WriteLine($"\n{passed} passed, {failed} failed");
return failed == 0 ? 0 : 1;

object Booking(int quantityKg, string mode = "trader", double buy = 500, double sell = 510, double brokerage = 0, double gst = 0, double brokerageGst = 0, int buyerDays = 0, string buyerTerms = "delivery") => new
{
    quantityKg, mode, buyPricePerKg = buy, sellPricePerKg = sell, buyerBrokeragePerKg = brokerage, supplierBrokeragePerKg = brokerage, gstPercent = gst, brokerageGstPercent = brokerageGst,
    buyerTerms = new { kind = buyerDays > 0 ? "days" : buyerTerms, days = buyerDays }, supplierTerms = new { kind = "delivery", days = 0 },
};
// Ids and times are random digits, which can hold a price by chance.
string Plain(string text) => System.Text.RegularExpressions.Regex.Replace(text, @"[0-9a-fA-F]{8}-?([0-9a-fA-F]{4}-?){3}[0-9a-fA-F]{12}|\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:\d\d)?", "");

string Id(Reply reply) => reply.Json.GetProperty("id").GetString()!;
void Section(string name) => Console.WriteLine($"\n{name}");
void Check(string name, bool ok)
{
    if (ok) passed++; else failed++;
    Console.WriteLine($"  {(ok ? "ok  " : "FAIL")} {name}");
}
string NextGstin()
{
    var first = $"24ABCDE{serial++}F1Z";
    return first + IsabgolBroker.Api.Gstin.CheckDigit(first);
}
Task<Reply> Register(Client who, string role, string brokerCode, string? whatsAppLanguage = null) =>
    who.Post("/register", new { role, name = "Test Person", company = "Test Company", city = "Unjha", gstin = NextGstin(), brokerCode, whatsApp = whatsAppLanguage is not null, language = whatsAppLanguage, dailyRate = whatsAppLanguage is not null });
async Task ApproveAll(Client broker)
{
    foreach (var p in (await broker.Get("/people")).Json.EnumerateArray().Where(p => p.GetProperty("status").GetString() == "pending"))
        await broker.Post($"/people/{p.GetProperty("id").GetString()}/decision", new { approve = true });
}

record Reply(HttpStatusCode Status, string Body)
{
    public bool Ok => (int)Status is >= 200 and < 300;
    public JsonElement Json => JsonDocument.Parse(Body).RootElement;
}

class Client
{
    readonly HttpClient _http = new() { BaseAddress = new Uri("http://127.0.0.1:5099") };
    public Client(string? token = null) { if (token is not null) _http.DefaultRequestHeaders.Authorization = new("Bearer", token); }
    /// <summary>The company to work as, for a number that has several.</summary>
    public string Company { set { _http.DefaultRequestHeaders.Remove("X-Company"); _http.DefaultRequestHeaders.Add("X-Company", value); } }
    public Task<Reply> Get(string path) => Read(_http.GetAsync(path));
    public Task<Reply> Post(string path, object body) => Read(_http.PostAsJsonAsync(path, body));
    public Task<Reply> Put(string path, object body) => Read(_http.PutAsJsonAsync(path, body));
    public Task<Reply> Delete(string path) => Read(_http.DeleteAsync(path));
    static async Task<Reply> Read(Task<HttpResponseMessage> sending)
    {
        using var response = await sending;
        return new Reply(response.StatusCode, await response.Content.ReadAsStringAsync());
    }
}

class CopyInMemory(Data data) : IStorage
{
    public bool Fails;
    public Data Load() => JsonSerializer.Deserialize<Data>(JsonSerializer.Serialize(data, Store.Json), Store.Json)!;
    public void Save(Data changed) { if (Fails) throw new IOException("disk full"); data = changed; }
}

record Sent(string Template, string Phone, string Language, string[] Values, string[] Payloads, string WhatsAppId);

/// <summary>Stands in for Meta: receives what the API sends, and taps buttons the way a person would.</summary>
class FakeWhatsApp : IDisposable
{
    readonly HttpListener _listener = new();
    readonly List<Sent> _sent = [];
    readonly HashSet<string> _taken = [];
    readonly HttpClient _http = new();
    public List<string> Replies { get; } = [];

    public FakeWhatsApp()
    {
        _listener.Prefixes.Add("http://127.0.0.1:5098/");
        _listener.Start();
        _ = Task.Run(async () =>
        {
            while (_listener.IsListening)
            {
                var call = await _listener.GetContextAsync();
                var body = JsonDocument.Parse(await new StreamReader(call.Request.InputStream).ReadToEndAsync()).RootElement;
                var id = "wamid." + Guid.NewGuid();
                var right = call.Request.Url!.AbsolutePath == "/v25.0/555/messages" && call.Request.Headers["Authorization"] == "Bearer token";
                lock (_sent)
                {
                    if (right && body.GetProperty("type").GetString() == "text") Replies.Add(body.GetProperty("text").GetProperty("body").GetString()!);
                    else if (right)
                    {
                        var template = body.GetProperty("template");
                        var parts = template.GetProperty("components").EnumerateArray().ToList();
                        string[] Read(string type, string field) => [.. parts.Where(p => p.GetProperty("type").GetString() == type).SelectMany(p => p.GetProperty("parameters").EnumerateArray()).Select(p => p.GetProperty(field).GetString()!)];
                        _sent.Add(new Sent(template.GetProperty("name").GetString()!, body.GetProperty("to").GetString()!, template.GetProperty("language").GetProperty("code").GetString()!, Read("body", "text"), Read("button", "payload"), id));
                    }
                }
                call.Response.StatusCode = right ? 200 : 400;
                await call.Response.OutputStream.WriteAsync(Encoding.UTF8.GetBytes($"{{\"messages\":[{{\"id\":\"{id}\"}}]}}"));
                call.Response.Close();
            }
        });
    }

    /// <summary>The next message of this kind to this person that no test has looked at yet.</summary>
    public async Task<Sent> Next(string phone, string template)
    {
        for (var i = 0; i < 100; i++)
        {
            lock (_sent)
                if (_sent.Find(m => m.Phone == "91" + phone && m.Template == template && !_taken.Contains(m.WhatsAppId)) is { } found) { _taken.Add(found.WhatsAppId); return found; }
            await Task.Delay(100);
        }
        throw new Exception($"No {template} was sent to {phone}");
    }

    public List<string> All(string phone) { lock (_sent) return [.. _sent.Where(m => m.Phone == "91" + phone).SelectMany(m => m.Values)]; }

    public Task<HttpStatusCode> Tap(Sent message, string phone, int button, string? signature = null) => Deliver(new
    {
        from = "91" + phone, id = "wamid.tap", type = "button", context = new { id = message.WhatsAppId }, button = new { payload = message.Payloads[button], text = "tapped" },
    }, signature);

    public Task Write(string phone, string text) => Deliver(new { from = "91" + phone, id = "wamid.text", type = "text", text = new { body = text } }, null);

    async Task<HttpStatusCode> Deliver(object message, string? signature)
    {
        var body = JsonSerializer.SerializeToUtf8Bytes(new { @object = "whatsapp_business_account", entry = new[] { new { changes = new[] { new { field = "messages", value = new { messages = new[] { message } } } } } } });
        using var request = new HttpRequestMessage(HttpMethod.Post, "http://127.0.0.1:5099/whatsapp/webhook") { Content = new ByteArrayContent(body) };
        request.Headers.Add("X-Hub-Signature-256", signature ?? "sha256=" + Convert.ToHexStringLower(HMACSHA256.HashData("secret"u8, body)));
        using var response = await _http.SendAsync(request);
        return response.StatusCode;
    }

    public void Dispose() => _listener.Close();
}
