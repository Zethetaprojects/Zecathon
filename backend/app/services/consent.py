"""The Zeckathon data consent form (Zeckathon Legal Policies, published 31 December 2026).

Participants tick every required item once per version of the form; the two optional items
(marketing, cookies) may be left. Each answer is kept as a ConsentRecord for audit.
Change CURRENT_VERSION whenever the wording changes: everyone is then asked again.
The wording itself lives in frontend/src/content/consentItems.ts, keyed the same way.
"""

CURRENT_VERSION = "2026-12-31"

REQUIRED_KEYS = (
    "policies",       # read the Terms, Privacy Policy, Refund Policy and Payment Terms
    "age",            # 18 or older, date of birth true
    "processing",     # collection and processing to receive the services
    "ai",             # processing by LLMs and AI services
    "profiling",      # behavioural and risk profiling
    "results",        # rubric-based results shared with employers, colleges and others
    "public",         # data treated as made public
    "transfer",       # transfer to any country / person, incl. for consideration
    "institution",    # shared with my educational institution
    "employers",      # profile and CV shared with employers and project partners
    "contest",        # shared with organisers, sponsors, knowledge partners and judges
    "ip",             # submissions and their IP belong to Zetheta
    "awards",         # no guarantee of third-party awards
    "read",           # read the form; how to withdraw
)
OPTIONAL_KEYS = ("marketing", "cookies")

# Roles that fill in the full participant form. Staff, judges and employers accept the
# Terms with a single tick instead (the profiling and sharing consents are about contestants).
PARTICIPANT_ROLES = ("participant",)


def is_current(user) -> bool:
    return bool(user is not None and user.consent_version == CURRENT_VERSION)


def needs_form(user) -> bool:
    role = getattr(user.role, "value", user.role)
    return role in PARTICIPANT_ROLES and not is_current(user)
