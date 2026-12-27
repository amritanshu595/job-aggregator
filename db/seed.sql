INSERT INTO companies (slug, name, ats_type, careers_url, config, is_enabled)
VALUES
    ('inmobi', 'InMobi', 'greenhouse', 'https://boards.greenhouse.io/inmobi', '{"board_token": "inmobi"}'::jsonb, TRUE),
    ('amazon', 'Amazon', 'amazon_custom', 'https://www.amazon.jobs/en/locations/india', '{"country": "IND"}'::jsonb, TRUE),
    ('google', 'Google', 'google_custom', 'https://www.google.com/about/careers/applications/jobs/results/', '{"location": "India", "max_pages": 15}'::jsonb, TRUE),
    ('visa', 'Visa', 'workday', 'https://visa.wd5.myworkdayjobs.com/Visa', '{"tenant": "visa", "wd_instance": "wd5", "site": "Visa", "search_text": "India", "max_pages": 5, "delay_seconds": 4.0}'::jsonb, TRUE),
    ('microsoft', 'Microsoft', 'eightfold', 'https://apply.careers.microsoft.com/careers', '{"domain": "microsoft.com", "location": "India", "max_pages": 30}'::jsonb, TRUE),
    ('bny', 'BNY', 'oracle_hcm', 'https://eofe.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/requisitions', '{"base_url": "https://eofe.fa.us2.oraclecloud.com", "site_number": "CX_1001", "max_pages": 20}'::jsonb, TRUE),
    ('atlassian', 'Atlassian', 'icims', 'https://www.atlassian.com/company/careers/all-jobs', '{"url": "https://www.atlassian.com/company/careers/all-jobs"}'::jsonb, TRUE),
    ('samsung', 'Samsung', 'workday', 'https://sec.wd3.myworkdayjobs.com/Samsung_Jobs', '{"tenant": "sec", "wd_instance": "wd3", "site": "Samsung_Jobs", "max_pages": 15, "delay_seconds": 3.0}'::jsonb, TRUE),
    ('nobroker', 'NoBroker', 'smartrecruiters', 'https://careers.smartrecruiters.com/NoBroker', '{"company_id": "NoBroker", "max_pages": 20}'::jsonb, TRUE),
    ('mastercard', 'Mastercard', 'workday', 'https://mastercard.wd1.myworkdayjobs.com/CorporateCareers', '{"tenant": "mastercard", "wd_instance": "wd1", "site": "CorporateCareers", "search_text": "India", "max_pages": 10, "delay_seconds": 3.0}'::jsonb, TRUE),
    ('walmart', 'Walmart', 'workday', 'https://walmart.wd504.myworkdayjobs.com/WalmartExternal', '{"tenant": "walmart", "wd_instance": "wd504", "site": "WalmartExternal", "search_text": "Bengaluru", "max_pages": 10, "delay_seconds": 3.0}'::jsonb, TRUE),
    ('adobe', 'Adobe', 'workday', 'https://adobe.wd5.myworkdayjobs.com/external_experienced', '{"tenant": "adobe", "wd_instance": "wd5", "site": "external_experienced", "search_text": "India", "max_pages": 10, "delay_seconds": 3.0}'::jsonb, TRUE),
    ('cisco', 'Cisco', 'phenom', 'https://careers.cisco.com/global/en', '{"base_url": "https://careers.cisco.com", "selected_fields": {"country": ["India"]}, "max_pages": 10}'::jsonb, TRUE),
    ('meesho', 'Meesho', 'lever', 'https://jobs.lever.co/meesho', '{"company_id": "meesho"}'::jsonb, TRUE)
ON CONFLICT (slug) DO NOTHING;
