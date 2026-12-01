const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

async function request(endpoint, options = {}) {
  const token = localStorage.getItem("skillpulse_token");

  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
  });

  let data = {};

  try {
    data = await response.json();
  } catch {
    data = {};
  }

  if (!response.ok) {
    throw new Error(
      data.error || `Request failed with status ${response.status}`
    );
  }

  return data;
}


async function fetchWorkerPhoto(workerId) {
  const token = localStorage.getItem("skillpulse_token");

  const response = await fetch(
    `${API_BASE_URL}/worker-photos/${workerId}`,
    {
      method: "GET",
      headers: token
        ? { Authorization: `Bearer ${token}` }
        : {},
    }
  );

  if (!response.ok) {
    throw new Error(`Could not load worker photo (${response.status})`);
  }

  return URL.createObjectURL(await response.blob());
}



async function uploadRequest(endpoint, file) {
  const token = localStorage.getItem("skillpulse_token");
  const formData = new FormData();

  formData.append("photo", file);

  const headers = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    method: "POST",
    headers,
    body: formData,
  });

  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }

  if (!response.ok) {
    throw new Error(
      data.error || `Upload failed with status ${response.status}`
    );
  }

  return data;
}


export const api = {
  get: (endpoint) =>
    request(endpoint, {
      method: "GET",
    }),

  post: (endpoint, body) =>
    request(endpoint, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  register: (body) =>
  request("/auth/register", {
    method: "POST",
    body: JSON.stringify(body),
  }),
  
  login: (body) =>
  request("/auth/login", {
    method: "POST",
    body: JSON.stringify(body),
  }),

  put: (endpoint, body) =>
    request(endpoint, {
      method: "PUT",
      body: JSON.stringify(body),
    }),

  delete: (endpoint) =>
    request(endpoint, {
      method: "DELETE",
    }),

  // Public homepage statistics
  publicStats: () => request("/stats"),

  // Public/open jobs
  jobs: (search = "") => {
    if (search && typeof search === "object") {
      const params = new URLSearchParams();
      Object.entries(search).forEach(([key, value]) => {
        if (value !== undefined && value !== null && String(value).trim() !== "") {
          params.set(key, String(value).trim());
        }
      });
      const query = params.toString();
      return request(`/jobs${query ? `?${query}` : ""}`);
    }
    return request(`/jobs${search ? `?q=${encodeURIComponent(search)}` : ""}`);
  },

  // Apply for a job
  apply: (jobId) =>
    request(`/jobs/${jobId}/apply`, {
      method: "POST",
    }),

  // Logged-in user's profile
  me: () => request("/auth/me"),

  // Worker profile
  workerProfile: () =>
    request("/worker/profile", {
      method: "GET",
    }),

  updateWorkerProfile: (data) =>
  request("/worker/profile", {
    method: "PUT",
    body: JSON.stringify(data),
  }),  
  
  contractorProfile: () =>
  request("/contractor/profile", {
    method: "GET",
  }),

  contractorJobs: () =>
  request("/contractor/jobs", {
      method: "GET",
    }),

    recommendations: (jobId) =>
    request(`/contractor/jobs/${jobId}/recommended-workers`, {
      method: "GET",
    }),

  // Emergency Worker Replacement
  reportWorkerUnavailable: (applicationId) =>
    request(`/contractor/applications/${applicationId}/report-unavailable`, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  replacementCandidates: (jobId) =>
    request(`/contractor/jobs/${jobId}/replacement-candidates`, {
      method: "GET",
    }),

  sendReplacementInvitation: (jobId, workerId, matchScore = 0) =>
    request(`/contractor/jobs/${jobId}/replacement-invitations`, {
      method: "POST",
      body: JSON.stringify({
        worker_id: workerId,
        match_score: matchScore,
      }),
    }),

  workerReplacementInvitations: () =>
    request("/worker/replacement-invitations", {
      method: "GET",
    }),

  acceptReplacementInvitation: (invitationId) =>
    request(`/worker/replacement-invitations/${invitationId}/accept`, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  rejectReplacementInvitation: (invitationId) =>
    request(`/worker/replacement-invitations/${invitationId}/reject`, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  applications: (jobId) =>
    request(`/contractor/jobs/${jobId}/applications`, {
      method: "GET",
    }),

// Create contractor job
  createJob: (jobData) =>
    request("/contractor/jobs", {
      method: "POST",
      body: JSON.stringify(jobData),
    }),  

  // Smart Wage Advisor
wageAdvisor: (data) =>
  request("/contractor/wage-advisor", {
    method: "POST",
    body: JSON.stringify(data),
  }),  

  updateJobStatus: (jobId, status) =>
  request(`/contractor/jobs/${jobId}/status`, {
    method: "POST",
    body: JSON.stringify({ status }),
  }),
    
    // Notifications
  notifications: () =>
    request("/notifications", {
      method: "GET",
    }),

  markNotificationRead: (notificationId) =>
    request(`/notifications/${notificationId}/read`, {
      method: "POST",
    }),

  markAllNotificationsRead: () =>
    request("/notifications/read-all", {
      method: "POST",
    }),

  // Update worker skills
  setSkills: (skillNames) =>
    request("/worker/skills", {
      method: "POST",
      body: JSON.stringify({
        skill_names: Array.isArray(skillNames)
          ? skillNames
          : String(skillNames)
              .split(",")
              .map((skill) => skill.trim())
              .filter(Boolean),
      }),
    }),

  // Read the signed-in worker's saved availability for a date
  getAvailability: (availableDate) =>
    request(`/worker/availability?available_date=${encodeURIComponent(availableDate)}`, {
      method: "GET",
    }),

  // Set worker availability
  setAvailability: (availableDate, isAvailable = true) =>
    request("/worker/availability", {
      method: "POST",
      body: JSON.stringify({
        available_date: availableDate,
        is_available: isAvailable,
      }),
    }),

  availability: (availableDate, isAvailable = true) =>
  request("/worker/availability", {
    method: "POST",
    body: JSON.stringify({
      available_date: availableDate,
      is_available: isAvailable,
    }),
  }),  

  // Recommended jobs for worker
  recommendedJobs: () =>
    request("/worker/jobs/recommended", {
      method: "GET",
    }),

  // Worker's submitted applications
  workerApplications: () =>
    request("/worker/applications", {
      method: "GET",
    }),

  // Worker dashboard statistics
workerStats: () =>
  request("/worker/dashboard-stats", {
    method: "GET",
  }),

workerDashboardStats: () =>
  request("/worker/dashboard-stats", {
    method: "GET",
  }),

// Contractor dashboard statistics
contractorStats: () =>
  request("/contractor/dashboard-stats", {
    method: "GET",
  }),


  // Rate a worker after job completion
  rateWorker: (applicationId, ratingValue, comment = "") =>
    request(`/contractor/applications/${applicationId}/rate`, {
      method: "POST",
      body: JSON.stringify({
        rating_value: Number(ratingValue),
        comment,
      }),
    }),

  // Admin dashboard
  adminStats: () => request("/admin/stats"),
  publicAnalytics: ({
  days = 0,
  skill_id = "",
  location = "",
} = {}) => {
  const params = new URLSearchParams();

  params.set("days", String(days));

  if (skill_id) {
    params.set("skill_id", String(skill_id));
  }

  if (location) {
    params.set("location", location);
  }

  return request(
    `/public/analytics?${params.toString()}`
  );
},
  workerAnalytics: ({
  days = 0,
  skill_id = "",
  location = "",
} = {}) => {
  const params = new URLSearchParams();

  params.set("days", String(days));

  if (skill_id) {
    params.set("skill_id", String(skill_id));
  }

  if (location) {
    params.set("location", location);
  }

  return request(
    `/worker/analytics?${params.toString()}`
  );
},

  // Contractor Analytics Dashboard
  contractorAnalytics: ({
    days = 0,
    skill_id = "",
    location = ""
  } = {}) => {

    const params = new URLSearchParams();

    params.set("days", String(days));

    if (skill_id) {
      params.set("skill_id", String(skill_id));
    }

    if (location) {
      params.set("location", location);
    }

    return request(
      `/contractor/analytics?${params.toString()}`
    );
  },



  // Admin Analytics Dashboard
  adminAnalytics: ({ days = 0, skill_id = "", location = "" } = {}) => {
    const params = new URLSearchParams();

    params.set("days", String(days));

    if (skill_id) {
      params.set("skill_id", String(skill_id));
    }

    if (location) {
      params.set("location", location);
    }

    return request(`/admin/analytics?${params.toString()}`);
  },


  // List workers, optionally filtered by verification status
  adminWorkers: (status = "") =>
    request(
      `/admin/workers${status ? `?verification_status=${encodeURIComponent(status)}` : ""}`
    ),

  // Update a worker's verification status
  verifyWorker: (workerId, verificationStatus) =>
    request(`/admin/workers/${workerId}/verify`, {
      method: "POST",
      body: JSON.stringify({
        verification_status: verificationStatus,
      }),
    }),

  // Admin contractor and job lists
  adminContractors: () => request("/admin/contractors"),
  adminJobs: (status = "") =>
    request(`/admin/jobs${status ? `?status=${encodeURIComponent(status)}` : ""}`),


  // Upload the logged-in worker's profile photo
  uploadWorkerPhoto: (file) =>
    uploadRequest("/worker/photo", file),

  // Retrieve an authenticated worker profile photo
fetchWorkerPhoto: (workerId) =>
  fetchWorkerPhoto(workerId),

  // Admin-assisted worker photo upload
  uploadAdminWorkerPhoto: (workerId, file) =>
    uploadRequest(`/admin/workers/${workerId}/photo`, file),



};

export const healthCheck = () => api.get("/health");