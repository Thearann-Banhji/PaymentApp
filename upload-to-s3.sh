#!/bin/bash
# Upload our project files to the S3 bucket
# Built JS/CSS/assets have content hashes in their names: cache them for a year.
aws s3 cp dist s3://billz-pay-invoices --recursive --profile default \
    --exclude "*.html" --exclude "metadata.json" \
    --cache-control "public, max-age=31536000, immutable"
# HTML must be checked on every open, or Telegram's webview keeps starting an
# old build (it caches pages without a Cache-Control header).
aws s3 cp dist s3://billz-pay-invoices --recursive --profile default \
    --exclude "*" --include "*.html" --include "metadata.json" \
    --cache-control "no-cache, no-store, must-revalidate"

#!/bin/bash
# Empty the S3 bucket
#aws s3 rm s3://staging-connect.banhji.com --recursive --profile nimol
# Upload our project files to the S3 bucket
#aws s3 cp staging/$(date +'%Y-%m-%d')-staging/ s3://staging-connect.banhji.com --recursive --profile nimol

# Invalidate cloudfront staging 
aws cloudfront create-invalidation \
    --distribution-id E3I9VAG2SXIMUY \
    --paths "/*" \
    --profile default