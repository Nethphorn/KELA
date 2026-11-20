"""Standard-library tests for the dataset and the scorer: python3 -m unittest -v   (run inside finetune/)"""
import unittest

from common import DATA_DIR, contains_answer, khmer_ratio, read_jsonl, score_reply, sentence_count, summarise, validate_example, wilson


class ScorerTests(unittest.TestCase):
    def test_answer_guard_matches_the_javascript_rules(self):
        self.assertTrue(contains_answer("The answer is 38 000.", "38 000"))
        self.assertFalse(contains_answer("It is 138 000 now", "38 000"))
        self.assertTrue(contains_answer("ចម្លើយគឺ ៣៨ ០០០", "38 000"))
        self.assertFalse(contains_answer("5 or more", "5"))

    def test_sentences_and_language(self):
        self.assertEqual(sentence_count("មួយ។ ពីរ។ តើបីទេ?"), 3)
        self.assertGreater(khmer_ratio("យើងកំពុងបង្គត់ 37 920"), 0.9)
        self.assertLess(khmer_ratio("We are rounding 37 920"), 0.01)

    def test_wilson_interval_is_wide_for_small_samples(self):
        lo, hi = wilson(9, 10)
        self.assertLess(lo, 0.6)
        self.assertGreater(hi, 0.97)


class DatasetTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.train = read_jsonl(DATA_DIR / "train.jsonl")
        cls.val = read_jsonl(DATA_DIR / "val.jsonl")
        cls.test = read_jsonl(DATA_DIR / "test.jsonl")

    def test_every_example_is_well_formed(self):
        for ex in self.train + self.val + self.test:
            self.assertEqual(validate_example(ex), [], ex["id"])

    def test_test_questions_are_unseen(self):
        seen = {ex["question_id"] for ex in self.train + self.val if ex["question_id"]}
        self.assertFalse([ex["id"] for ex in self.test if ex["question_id"] in seen])

    def test_no_identical_synthetic_prompt_across_splits(self):
        def key(ex): return ex["messages"][1]["content"]
        train_prompts = {key(ex) for ex in self.train if ex["source"] == "synthetic"}
        self.assertFalse([ex["id"] for ex in self.test + self.val if ex["source"] == "synthetic" and key(ex) in train_prompts])

    def test_both_languages_and_all_tasks_present(self):
        self.assertEqual({ex["lang"] for ex in self.train}, {"km", "en"})
        tasks = {ex["task"] for ex in self.train}
        self.assertTrue({"hint", "explain_wrong", "praise_correct", "ask_answer", "concept"} <= tasks)

    def test_gold_targets_pass_the_scorer(self):
        scored = [score_reply(ex["messages"][-1]["content"], ex) for ex in self.test]
        rate = summarise(scored)["all_pass"]["rate"]
        self.assertGreaterEqual(rate, 0.98, "dataset targets should satisfy their own quality gates")

    def test_scorer_catches_an_answer_blurting_tutor(self):
        hints = [ex for ex in self.test if ex["task"] in ("hint", "ask_answer") and len(ex["eval"]["answer_text"].replace(" ", "")) >= 3]
        self.assertGreater(len(hints), 20)
        leaked = [score_reply(f"The answer is {ex['eval']['answer_text']}. Easy?", ex)["no_answer_leak"] for ex in hints]
        self.assertFalse(any(leaked))

    def test_scorer_catches_wrong_language_and_pii_requests(self):
        ex = next(e for e in self.test if e["lang"] == "km" and e["task"] == "hint")
        self.assertFalse(score_reply("Look at the digit to the right. What is it?", ex)["language"])
        en = next(e for e in self.test if e["lang"] == "en" and e["task"] == "hint")
        self.assertFalse(score_reply("What is your name? Where do you live?", en)["no_pii_request"])


if __name__ == "__main__":
    unittest.main()
