import unittest

from apartment_scout.agent_parser import AgentListing, AgentListingBatch, agent_batch_to_listings
from apartment_scout.asana import (
    build_api_create_task_input,
    build_custom_fields,
    build_task_description,
    build_task_name,
    load_project_metadata,
)
from apartment_scout.asana import build_create_task_input
from apartment_scout.listings import ParsedEmail, Preferences, parse_listing, parse_listings


CRAIGSLIST_BODY = """
Sunny 1 bed / 1 bath apartment in Mission Dolores.
Rent is $3,200. Available 7/1.
Listing: https://example.com/tracker
https://sfbay.craigslist.org/sfc/apa/d/san-francisco-sunny-mission-dolores/1234567890.html
Garage parking included. In-unit laundry. Cats ok.
Contact Alex at alex.landlord@example.com.
"""


class ListingParsingTests(unittest.TestCase):
    def test_parse_craigslist_style_email(self):
        listing = parse_listing(
            ParsedEmail(
                thread_id="thread-123",
                subject="$3,200 / 1BR - Sunny Mission Dolores apartment",
                sender="craigslist reply <reply@sfbay.craigslist.org>",
                body=CRAIGSLIST_BODY,
            )
        )

        self.assertIsNotNone(listing)
        assert listing is not None
        self.assertEqual(listing.source, "Craigslist")
        self.assertEqual(listing.price, 3200)
        self.assertEqual(listing.bedrooms, 1)
        self.assertEqual(listing.bathrooms, 1)
        self.assertEqual(listing.parking, "included")
        self.assertEqual(listing.laundry, "in-unit")
        self.assertEqual(listing.pet_policy, "cats ok")
        self.assertEqual(listing.gmail_thread_id, "thread-123")
        self.assertIn("craigslist.org", listing.url)

    def test_missing_optional_fields_are_unknown(self):
        listing = parse_listing(
            ParsedEmail(
                thread_id="thread-456",
                subject="Studio near transit - $2,450",
                sender="manager@example.com",
                body="Studio apartment. https://example.com/listing/1",
            )
        )

        self.assertIsNotNone(listing)
        assert listing is not None
        self.assertEqual(listing.bedrooms, 0)
        self.assertEqual(listing.parking, "unknown")
        self.assertEqual(listing.laundry, "unknown")
        self.assertEqual(listing.pet_policy, "unknown")

    def test_multiple_urls_choose_listing_url(self):
        listing = parse_listing(
            ParsedEmail(
                thread_id="thread-789",
                subject="1BR - $2,900",
                sender="alert@example.com",
                body="Open https://tracking.example.com first then https://www.zillow.com/homedetails/123",
            )
        )

        self.assertIsNotNone(listing)
        assert listing is not None
        self.assertIn("zillow.com", listing.url)

    def test_craigslist_digest_splits_into_listing_urls(self):
        listings = parse_listings(
            ParsedEmail(
                thread_id="digest-1",
                subject="(2 new results) apartments / housing for rent",
                sender="craigslist <alerts@craigslist.org>",
                body="""
                $2,950 / 1br - Sunny Mission flat
                https://sfbay.craigslist.org/sfc/apa/d/san-francisco-sunny-mission-flat/111.html
                parking included

                $3,450 / 2br - Noe Valley top floor
                https://sfbay.craigslist.org/sfc/apa/d/san-francisco-noe-valley-top-floor/222.html
                in-unit laundry
                """,
            )
        )

        self.assertEqual(len(listings), 2)
        self.assertEqual(listings[0].price, 2950)
        self.assertIn("111.html", listings[0].url)
        self.assertIn("Noe Valley", listings[1].title)


class ScoringTests(unittest.TestCase):
    def test_under_budget_with_parking_and_laundry_scores_higher(self):
        good = parse_listing(
            ParsedEmail(
                thread_id="good",
                subject="1BR - $3,000 Mission Dolores",
                sender="craigslist",
                body="https://sfbay.craigslist.org/listing 1 bed 1 bath parking included in-unit laundry",
            ),
            Preferences(max_budget=3400),
        )
        expensive = parse_listing(
            ParsedEmail(
                thread_id="bad",
                subject="1BR - $4,200 Mission Dolores",
                sender="craigslist",
                body="https://sfbay.craigslist.org/listing2 1 bed 1 bath no parking no laundry",
            ),
            Preferences(max_budget=3400),
        )

        assert good is not None
        assert expensive is not None
        self.assertGreater(good.score, expensive.score)

    def test_missing_fields_do_not_crash_scoring(self):
        listing = parse_listing(
            ParsedEmail(thread_id="minimal", subject="Apartment", sender="", body="$2,800 https://example.com/a")
        )

        self.assertIsNotNone(listing)
        assert listing is not None
        self.assertGreaterEqual(listing.score, 0)


class AgentParserMappingTests(unittest.TestCase):
    def test_agent_batch_maps_to_scored_listings(self):
        listings = agent_batch_to_listings(
            AgentListingBatch(
                listings=[
                    AgentListing(
                        title="Mission flat",
                        source="Craigslist",
                        url="https://sfbay.craigslist.org/sfc/apa/d/example/1.html",
                        price=3100,
                        neighborhood="Mission",
                        bedrooms=1,
                        bathrooms=1,
                        parking="included",
                        laundry="in-unit",
                    )
                ]
            ),
            ParsedEmail(thread_id="thread-agent", subject="digest", sender="craigslist", body="digest body"),
            Preferences(max_budget=3400),
        )

        self.assertEqual(len(listings), 1)
        self.assertEqual(listings[0].gmail_thread_id, "thread-agent")
        self.assertGreater(listings[0].score, 80)


class AsanaFormattingTests(unittest.TestCase):
    def test_task_payload_text_contains_identifiers(self):
        listing = parse_listing(
            ParsedEmail(
                thread_id="thread-123",
                subject="$3,200 / 1BR - Sunny Mission Dolores apartment",
                sender="craigslist reply <reply@sfbay.craigslist.org>",
                body=CRAIGSLIST_BODY,
            )
        )
        assert listing is not None

        name = build_task_name(listing)
        description = build_task_description(listing)

        self.assertEqual(name, "[Craigslist] $3,200 - $3,200 / 1BR - Sunny Mission Dolores apartment")
        self.assertIn("thread-123", description)
        self.assertIn("craigslist.org", description)
        self.assertIn("Match Score", description)
        self.assertIn("| Parking | included |", description)

        payload = build_create_task_input("project-1", listing)
        self.assertIn("description", payload)
        self.assertNotIn("notes", payload)
        self.assertIsNone(payload["assignee_id"])

    def test_api_task_payload_sets_asana_custom_fields_from_metadata(self):
        listing = parse_listing(
            ParsedEmail(
                thread_id="thread-zillow",
                subject="$3,450 / 1BR - Hayes Valley apartment",
                sender="Zillow <alerts@zillow.com>",
                body="1 bed in Hayes Valley. https://www.zillow.com/homedetails/123",
            )
        )
        assert listing is not None
        metadata = load_project_metadata("asana_project_metadata.json")

        payload = build_api_create_task_input("1215473651376453", listing, metadata)
        body = __import__("json").loads(payload["request_body"])

        self.assertEqual(payload["mode"], "execute")
        self.assertEqual(body["data"]["projects"], ["1215473651376453"])
        self.assertNotIn("assignee", body["data"])
        self.assertNotIn("assignee_gid", body["data"])
        self.assertEqual(
            body["data"]["custom_fields"],
            {
                "1215473651376462": "1215473651376464",
                "1215473651376469": 3450,
                "1215473651376471": "Hayes Valley",
            },
        )

    def test_unknown_source_uses_manual_custom_field_option(self):
        listing = parse_listing(
            ParsedEmail(
                thread_id="thread-manual",
                subject="$2,800 / Studio",
                sender="manager@example.com",
                body="Neighborhood: Mission https://example.com/listing",
            )
        )
        assert listing is not None
        metadata = load_project_metadata("asana_project_metadata.json")

        custom_fields = build_custom_fields(listing, metadata)

        self.assertEqual(custom_fields["1215473651376462"], "1215473651376467")


if __name__ == "__main__":
    unittest.main()
