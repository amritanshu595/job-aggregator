import unittest

from scraper.filters import classify_job


class TestClassifyJob(unittest.TestCase):
    def test_titles(self) -> None:
        cases = [
            # (title, department, expected_exp, expected_role, expected_keep)
            ("Software Engineer", None, "unspecified", "swe", True),
            ("Backend Developer", "Engineering", "unspecified", "swe", True),
            ("SDE I", None, "fresher", "swe", True),
            ("SDE-1", None, "fresher", "swe", True),
            ("SDE II", None, "senior", "swe", False),
            ("SDE-3", None, "senior", "swe", False),
            ("Senior Software Engineer", None, "senior", "swe", False),
            ("Sr. Backend Engineer", None, "senior", "swe", False),
            ("Principal Architect", None, "senior", "other", False),
            ("Staff Platform Engineer", None, "senior", "devops", False),
            ("AI Research Intern", None, "fresher", "ml", True),
            ("Machine Learning Engineer - New Grad", None, "fresher", "ml", True),
            ("Applied Scientist", None, "unspecified", "ml", True),
            ("Data Engineer - New Grad", None, "fresher", "data", True),
            ("Business Intelligence Engineer, 0-2 yrs", None, "fresher", "data", True),
            ("Site Reliability Engineer", None, "unspecified", "devops", True),
            ("Cloud Engineer (Kubernetes)", None, "unspecified", "devops", True),
            ("Warehouse Associate", "Operations", "fresher", "other", False),
            ("HR Recruiter", "People", "unspecified", "other", False),
            ("Software Development Manager", None, "senior", "swe", False),
            ("Graduate Engineer Trainee", None, "fresher", "swe", True),
            ("Tech Intern", None, "fresher", "swe", True),
            ("Engineer II", "Platform Engineering", "senior", "other", False),
            ("Junior QA Engineer", None, "fresher", "swe", True),
            ("Data Scientist, 5+ years", None, "senior", "ml", False),
            ("Associate", "Software Engineering", "fresher", "swe", True),
            ("Sales Executive", "Revenue", "unspecified", "other", False),
            ("Mgr, Software Development", None, "senior", "swe", False),
            ("Software Development Engineer 3", None, "senior", "swe", False),
            ("Data Engineer 3 - PySpark", None, "senior", "data", False),
            ("Applied Scientist II", None, "senior", "ml", False),
            ("Software Engineer | 5 - 7 Years", None, "senior", "swe", False),
            ("Backend Engineer (3-5 yrs)", None, "senior", "swe", False),
            ("SDE | 0 - 2 Years", None, "unspecified", "swe", True),
            ("Network Engineer | 4+ years", None, "senior", "other", False),
        ]

        for title, dept, exp_level, role_cat, keep in cases:
            with self.subTest(title=title, department=dept):
                actual = classify_job(title, dept)
                self.assertEqual(actual, (exp_level, role_cat, keep))


if __name__ == "__main__":
    unittest.main()
