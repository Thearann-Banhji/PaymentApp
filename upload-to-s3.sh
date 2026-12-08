#!/bin/bash
# Upload our project files to the S3 bucket
aws s3 cp dist s3://billz-pay-invoices --recursive --profile default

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