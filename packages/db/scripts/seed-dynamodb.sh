#!/bin/bash
ENDPOINT="http://localhost:8000"
REGION="us-east-1"

for TABLE in org-settings sessions rate-limits webhook-delivery feature-flags; do
  echo "Creating table: $TABLE"
  aws dynamodb create-table \
    --endpoint-url $ENDPOINT \
    --region $REGION \
    --table-name "playa-os-${TABLE}" \
    --attribute-definitions AttributeName=pk,AttributeType=S \
    --key-schema AttributeName=pk,KeyType=HASH \
    --billing-mode PAY_PER_REQUEST \
    --no-cli-pager 2>/dev/null && echo "  Created" || echo "  Already exists"
done
echo "Done"
