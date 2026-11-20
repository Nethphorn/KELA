"""What KELA's Khmer voice is asked to say for text Gemma writes.  .venv-speech/bin/python -m unittest speech/test_khmer_text.py"""
import unittest

from khmer_text import for_speech


class ForSpeech(unittest.TestCase):
    def check(self, text, spoken):
        self.assertEqual(for_speech(text), spoken)

    def test_numbers_and_maths(self):
        self.check("46 + 37 = ?", "សែសិបប្រាំមួយ បូក សាមសិបប្រាំពីរ ស្មើ ?")
        self.check("3/4 + 1/4 = 4/4", "បីភាគបួន បូក មួយភាគបួន ស្មើ បួនភាគបួន")
        self.check("១០ ០០០", "មួយម៉ឺន")
        self.check("1,000,000", "មួយលាន")      # was "មួយ,សូន្យ,សូន្យ"
        self.check("80,960", "ប្រាំបីម៉ឺនប្រាំបួនរយហុកសិប")
        self.check("1, 2, 3", "មួយ, ពីរ, បី")   # a list, not a thousands separator

    def test_decimals_percent_units(self):
        self.check("2.5", "ពីរក្បៀសប្រាំ")
        self.check("50% នៃ 10", "ហាសិប ភាគរយ នៃ ដប់")
        self.check("10 cm", "ដប់ សង់ទីម៉ែត្រ")
        self.check("25°C", "ម្ភៃប្រាំ អង្សាសេ")
        self.check("10 kg + 5 kg", "ដប់ គីឡូក្រាម បូក ប្រាំ គីឡូក្រាម")

    def test_dates_and_times(self):
        self.check("ថ្ងៃទី 15/11/2026", "ថ្ងៃទីដប់ប្រាំ ខែវិច្ឆិកា ឆ្នាំពីរពាន់ម្ភៃប្រាំមួយ")  # not "fifteen elevenths"
        self.check("ម៉ោង 7:30", "ម៉ោងប្រាំពីរ សាមសិបនាទី")
        self.check("ម៉ោង 9:00", "ម៉ោងប្រាំបួន")

    def test_formatting_is_not_spoken(self):
        self.check("KELA ជួយអ្នក។", "កេឡា ជួយអ្នក។")
        self.check("$6 - 2$", "ប្រាំមួយ ដក ពីរ")
        self.check("**ចំណាំ** ល្អ ✅", "ចំណាំ ល្អ ")
        self.check("តើ​ពេល​យើង", "តើពេលយើង")
        self.check("មួយ។\n\nពីរ", "មួយ។ ពីរ")


if __name__ == "__main__":
    unittest.main()
