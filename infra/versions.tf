terraform {
  required_version = "~> 1.13"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.28"
    }
  }

  # State in a private R2 bucket (infra/README.md), never in the repository: it holds
  # every managed value in plain text. The endpoint, which names the account, comes
  # from AWS_ENDPOINT_URL_S3; the R2 token from AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY.
  backend "s3" {
    bucket       = "wonkatron-tofu-state"
    key          = "website/terraform.tfstate"
    region       = "auto"
    use_lockfile = true

    # R2 is S3-compatible, not AWS.
    use_path_style              = true
    skip_credentials_validation = true
    skip_region_validation      = true
    skip_requesting_account_id  = true
    skip_metadata_api_check     = true
    skip_s3_checksum            = true
  }
}

# Authenticates with CLOUDFLARE_API_TOKEN.
provider "cloudflare" {}
