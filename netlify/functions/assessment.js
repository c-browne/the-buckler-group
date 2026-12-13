// netlify/functions/assessment.js
// The Buckler Group
// Strategic Session Executive Debrief → Airtable
// Stable Production Version v3.3
//
// Required Netlify environment variables:
// AIRTABLE_TOKEN
// AIRTABLE_BASE_ID
// AIRTABLE_ASSESSMENT_TABLE

const AIRTABLE_API_URL = "https://api.airtable.com/v0";

const AIRTABLE_TABLE =
  process.env.AIRTABLE_ASSESSMENT_TABLE ||
  "Strategic Session Executive Debrief";

const SUCCESS_REDIRECT = "/assessment-thank-you/";

/**
 * Standard JSON response.
 */
function jsonResponse(statusCode, body) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Cache-Control": "no-store",
    },
    body: JSON.stringify(body),
  };
}

/**
 * Successful browser-form redirect.
 */
function redirectResponse(location = SUCCESS_REDIRECT) {
  return {
    statusCode: 302,
    headers: {
      Location: location,
      "Cache-Control": "no-store",
    },
    body: "",
  };
}

/**
 * Clean a submitted value.
 */
function clean(value) {
  if (value === undefined || value === null) {
    return "";
  }

  if (Array.isArray(value)) {
    return value
      .map((item) => String(item).trim())
      .filter(Boolean);
  }

  return String(value).trim();
}

/**
 * Normalize checkbox, multiple-select, or
 * comma-separated values into an array.
 */
function normalizeArray(value) {
  if (
    value === undefined ||
    value === null ||
    value === ""
  ) {
    return [];
  }

  if (Array.isArray(value)) {
    return value
      .map((item) => String(item).trim())
      .filter(Boolean);
  }

  return String(value)
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Remove blank values before sending to Airtable.
 */
function removeEmptyFields(fields) {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => {
      if (Array.isArray(value)) {
        return value.length > 0;
      }

      return value !== "";
    })
  );
}

/**
 * Read the request content type.
 */
function getContentType(event) {
  return (
    event.headers?.["content-type"] ||
    event.headers?.["Content-Type"] ||
    ""
  );
}

/**
 * Determine whether the request body is JSON.
 */
function isJsonRequest(event) {
  return getContentType(event).includes(
    "application/json"
  );
}

/**
 * Parse JSON or standard form-encoded submissions.
 */
/**
 * Logging helpers. Server logs must not carry respondent personal data.
 */
function redactPersonalData(value) {
  return String(value || "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/"[^"]*"/g, '"[redacted]"')
    .slice(0, 200);
}

function safeAirtableErrorType(result) {
  const type =
    typeof result?.error === "string"
      ? result.error
      : result?.error?.type;

  return typeof type === "string" &&
    /^[A-Z0-9_]+$/.test(type)
    ? type
    : "UNKNOWN";
}

function parseRequestBody(event) {
  if (!event.body) {
    return {};
  }

  const contentType = getContentType(event);

  if (contentType.includes("application/json")) {
    try {
      return JSON.parse(event.body);
    } catch {
      throw new Error(
        "The submitted JSON body is invalid."
      );
    }
  }

  const params = new URLSearchParams(event.body);
  const data = {};

  for (const [rawKey, value] of params.entries()) {
    const isArrayField = rawKey.endsWith("[]");

    const key = isArrayField
      ? rawKey.slice(0, -2)
      : rawKey;

    if (
      Object.prototype.hasOwnProperty.call(data, key)
    ) {
      if (!Array.isArray(data[key])) {
        data[key] = [data[key]];
      }

      data[key].push(value);
    } else {
      data[key] = isArrayField
        ? [value]
        : value;
    }
  }

  return data;
}

/**
 * Basic email-address validation.
 */
function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
    value
  );
}

/**
 * Safely parse Airtable's response.
 */
function parseAirtableResponse(responseText) {
  if (!responseText) {
    return {};
  }

  try {
    return JSON.parse(responseText);
  } catch {
    return {
      error: {
        type: "INVALID_AIRTABLE_RESPONSE",
        message:
          responseText ||
          "Airtable returned an invalid response.",
      },
    };
  }
}

exports._test = {
  redactPersonalData,
  safeAirtableErrorType,
};

exports.handler = async function handler(event) {
  /**
   * Browser preflight request.
   */
  if (event.httpMethod === "OPTIONS") {
    return {
      statusCode: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers":
          "Content-Type",
        "Access-Control-Allow-Methods":
          "POST, OPTIONS",
        "Cache-Control": "no-store",
      },
      body: "",
    };
  }

  /**
   * Accept POST requests only.
   */
  if (event.httpMethod !== "POST") {
    return jsonResponse(405, {
      error: "Method not allowed.",
    });
  }

  const accessToken =
    process.env.AIRTABLE_TOKEN;

  const baseId =
    process.env.AIRTABLE_BASE_ID;

  /**
   * Confirm Airtable configuration.
   */
  if (!accessToken || !baseId) {
    console.error(
      "Missing Airtable environment variables.",
      {
        hasAirtableToken: Boolean(accessToken),
        hasAirtableBaseId: Boolean(baseId),
        tableName: AIRTABLE_TABLE,
      }
    );

    return jsonResponse(500, {
      error:
        "Airtable integration is not configured.",
      missing: {
        AIRTABLE_TOKEN: !accessToken,
        AIRTABLE_BASE_ID: !baseId,
      },
    });
  }

  try {
    const submission =
      parseRequestBody(event);

    /**
     * Honeypot spam protection.
     */
    if (clean(submission["bot-field"])) {
      console.warn(
        "Executive Debrief submission rejected by honeypot."
      );

      return jsonResponse(400, {
        error: "Invalid submission.",
      });
    }

    /**
     * Required values.
     */
    const fullName = clean(
      submission.full_name
    );

    const emailAddress = clean(
      submission.email_address
    );

    const attendanceStatus = clean(
      submission.attendance_status
    );

    const permissionToFollowUp = clean(
      submission.permission_to_follow_up
    );

    /**
     * Required-field validation.
     */
    if (!fullName) {
      return jsonResponse(400, {
        error: "Full Name is required.",
      });
    }

    if (!emailAddress) {
      return jsonResponse(400, {
        error: "Email Address is required.",
      });
    }

    if (!isValidEmail(emailAddress)) {
      return jsonResponse(400, {
        error:
          "Please enter a valid email address.",
      });
    }

    if (!attendanceStatus) {
      return jsonResponse(400, {
        error:
          "Attendance Status is required.",
      });
    }

    if (!permissionToFollowUp) {
      return jsonResponse(400, {
        error:
          "Permission to Follow Up is required.",
      });
    }

    /**
     * Stable Airtable field mapping.
     *
     * Only fields currently expected in the
     * Strategic Session Executive Debrief table
     * are included.
     *
     * Strategic Session Recommendation is excluded.
     * Date Submitted is excluded because it is computed.
     */
    const airtableFields =
      removeEmptyFields({
        "Full Name": fullName,

        "Email Address": emailAddress,

        "Attendance Status":
          attendanceStatus,

        "Participation Barrier":
          clean(
            submission.participation_barrier
          ),

        "Requested Follow-Up":
          normalizeArray(
            submission.requested_follow_up
          ),

        "Session Effectiveness":
          clean(
            submission.session_effectiveness
          ),

        "Greatest Impact":
          clean(
            submission.greatest_impact
          ),

        "Most Valuable Takeaway":
          clean(
            submission.most_valuable_takeaway
          ),

        "Greatest Development Barrier":
          clean(
            submission
              .greatest_development_barrier
          ),

        "Closed Executive Session Stakeholders":
          normalizeArray(
            submission
              .closed_session_stakeholders
          ),

        "Closed Session Topic":
          clean(
            submission.closed_session_topic
          ),

        "Investment Confidence":
          clean(
            submission.investment_confidence
          ),

        "Next TBG Offering":
          clean(
            submission.next_tbg_offering
          ),

        "Permission to Follow Up":
          permissionToFollowUp,
      });

    /**
     * Construct Airtable endpoint.
     */
    const airtableUrl =
      `${AIRTABLE_API_URL}/${baseId}/` +
      encodeURIComponent(AIRTABLE_TABLE);

    /**
     * Create Airtable record.
     */
    const airtableResponse =
      await fetch(airtableUrl, {
        method: "POST",
        headers: {
          Authorization:
            `Bearer ${accessToken}`,
          "Content-Type":
            "application/json",
        },
        body: JSON.stringify({
          records: [
            {
              fields: airtableFields,
            },
          ],
          typecast: true,
        }),
      });

    const responseText =
      await airtableResponse.text();

    const airtableResult =
      parseAirtableResponse(responseText);

    /**
     * Surface Airtable errors.
     */
    if (!airtableResponse.ok) {
      console.error(
        "Airtable Executive Debrief integration failed.",
        {
          status:
            airtableResponse.status,
          tableName:
            AIRTABLE_TABLE,
          // Log only Airtable's error code: provider messages can echo submitted values.
          errorType:
            safeAirtableErrorType(airtableResult),
          submittedFields:
            Object.keys(airtableFields),
        }
      );

      return jsonResponse(
        airtableResponse.status,
        {
          error:
            "Airtable Executive Debrief integration failed.",
          tableName:
            AIRTABLE_TABLE,
          details:
            airtableResult,
        }
      );
    }

    const recordId =
      airtableResult.records?.[0]?.id ||
      null;

    console.log(
      "Executive Debrief submitted successfully.",
      {
        tableName:
          AIRTABLE_TABLE,
        recordId,
      }
    );

    /**
     * JSON submissions receive JSON.
     */
    if (isJsonRequest(event)) {
      return jsonResponse(200, {
        success: true,
        message:
          "Executive Debrief submitted successfully.",
        redirect:
          SUCCESS_REDIRECT,
        recordId,
      });
    }

    /**
     * Standard browser submissions redirect
     * to the thank-you page.
     */
    return redirectResponse(
      `${SUCCESS_REDIRECT}?status=success`
    );
  } catch (error) {
    console.error(
      "Executive Debrief function error.",
      {
        name:
          error?.name,
        message:
          redactPersonalData(error?.message),
      }
    );

    return jsonResponse(500, {
      error:
        "The Executive Debrief could not be submitted.",
      details:
        error.message,
    });
  }
};
