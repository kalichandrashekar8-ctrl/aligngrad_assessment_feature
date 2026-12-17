# Putting the portal online at assessment.aligngrad.com

aligngrad.com runs on an Ubuntu server with nginx. The portal runs on **the same server**, beside the site, behind nginx with free HTTPS from Let's Encrypt. It takes about 15 minutes.

## What you need

- Access to the place where the aligngrad.com domain's DNS is managed (the domain registrar, or Cloudflare if the domain uses it).
- Someone who can log in to the aligngrad.com server with SSH and use `sudo`.

## Step 1: Add the DNS record

In the DNS settings for aligngrad.com, add:

| Type | Name | Value | TTL |
|---|---|---|---|
| A | `assessment` | the server's IP address (the same one `aligngrad.com` uses) | Automatic or 300 |

If the domain uses Cloudflare, set the record to **DNS only** (grey cloud) for the first setup, so the HTTPS certificate can be issued. You can turn the proxy back on afterwards with SSL mode **Full (strict)**.

DNS changes usually work within 5–30 minutes.

## Step 2: Get the code onto the server

Log in to the server, then:

```bash
cd ~
git clone https://github.com/kalichandrashekar8-ctrl/aligngrad_assessment_feature.git
cd aligngrad_assessment_feature
```

The repository is private, so git asks for a GitHub login. Use a GitHub personal access token as the password, or set up a deploy key.

## Step 3: Run the setup script

```bash
sudo EMAIL=you@example.com bash deploy/setup.sh
```

Use a real email address: Let's Encrypt sends certificate expiry notices there.

The script:

1. Installs Node.js 22 if needed.
2. Copies the app to `/opt/aligngrad-assessment`.
3. Keeps results and photos in `/var/lib/aligngrad-assessment`.
4. Creates a strong admin password and handoff key.
5. Starts the app as a background service on port 3100, reachable only from the server itself.
6. Adds an nginx site for `assessment.aligngrad.com` and gets the HTTPS certificate.

It does not touch the nginx settings for aligngrad.com itself.

**At the end it prints the admin password and handoff key once. Save both in a password manager.**

If port 3100 is already used by something else, it stops and tells you; run it again with `PORT=3200`.

## Step 4: Check it

- https://assessment.aligngrad.com: the candidate page
- https://assessment.aligngrad.com/admin: the recruiter page (use the admin password)

Take one test yourself with your webcam.

## Updating later

```bash
cd ~/aligngrad_assessment_feature
git pull
sudo bash deploy/setup.sh
```

Results, photos and passwords are kept.

## Useful commands

| What | Command |
|---|---|
| Is it running? | `systemctl status aligngrad-assessment` |
| See the app's log | `journalctl -u aligngrad-assessment -n 100` |
| Restart it | `sudo systemctl restart aligngrad-assessment` |
| Change settings (passwords, camera, self-apply) | `sudo nano /etc/aligngrad-assessment.env`, then restart |
| Back up results and photos | `sudo tar czf assessment-backup.tgz /var/lib/aligngrad-assessment` |

## When AlignGrad's Apply button is connected

Set `SELF_APPLY=false` in `/etc/aligngrad-assessment.env` and restart, so tests can only be started from AlignGrad (see "Connecting it to AlignGrad" in the main README).
