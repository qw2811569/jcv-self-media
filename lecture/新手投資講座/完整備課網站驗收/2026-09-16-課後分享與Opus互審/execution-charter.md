# Course public materials release
User requested actual shareable after-class URL and synchronization of course materials. Scope: exactly 8 HTML files, no private coach, no secrets, no auth/service changes.
Bundle SHA256 18867f39e6025543e58189fe010e4b6c75c259565c429e2e777fe15ed7206f8a
Publisher SHA256 1b1c45068352fed65ae95e8a4cda95247ec2da3cd00d391acc68b05ecc56e829
Baseline manifest public-baseline.sha256 freezes all retained files. Existing pointer is checked immediately before switch.
Run same VM replay (including tree drift and rollback mutation) using exact script/bundle. Only after review closes publish with same SHA. Preserve old release for rollback. Verify all 8 live HTTP bodies against manifest, browser navigation and inputs; do not equate local preview to live.
