# The website's part of the zone only. DNS records for anything else (mail and the
# like) are not managed here: this repository is public.
# The Worker and its custom domains are deployed by Wrangler (wrangler.jsonc).

data "cloudflare_zone" "site" {
  filter = {
    name = var.zone_name
  }
}

# These cover every proxied name in the zone, not only the website's.
resource "cloudflare_zone_setting" "site" {
  for_each = {
    always_use_https   = "on"
    min_tls_version    = "1.2" # which every browser of the last decade has
    browser_cache_ttl  = 0     # as the site's own headers say
    hotlink_protection = "off" # images may show on other sites
    always_online      = "off" # a Worker has no origin server to be down
  }

  zone_id    = data.cloudflare_zone.site.zone_id
  setting_id = each.key
  value      = each.value
}

# A zone has one ruleset per phase, so this owns every dynamic redirect in the zone.
# It runs before always_use_https, so http://www reaches https on the apex in one hop.
resource "cloudflare_ruleset" "redirects" {
  zone_id     = data.cloudflare_zone.site.zone_id
  name        = "Website redirects"
  description = "Managed by OpenTofu in adamsthws/wonkatron.com (infra/)"
  kind        = "zone"
  phase       = "http_request_dynamic_redirect"

  rules = [
    {
      description = "www to the apex"
      expression  = "(http.host eq \"www.${var.zone_name}\")"
      action      = "redirect"
      action_parameters = {
        from_value = {
          status_code           = 301
          preserve_query_string = true
          target_url = {
            expression = "concat(\"https://${var.zone_name}\", http.request.uri.path)"
          }
        }
      }
    },
  ]
}
