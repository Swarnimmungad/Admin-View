// src/services/adminActions.ts
class AdminActionsService {
  private baseUrl = "http://localhost:5001/api/actions";

  private getHeaders() {
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${localStorage.getItem("adminToken")}`,
    };
  }

  async sendAlert(employeeId: string, message: string, severity = "medium") {
    const response = await fetch(`${this.baseUrl}/send-alert/${employeeId}`, {
      method: "POST",
      headers: this.getHeaders(),
      body: JSON.stringify({ message, severity }),
    });
    return response.json();
  }

  async blockAccess(employeeId: string, reason = "Security concern") {
    const response = await fetch(`${this.baseUrl}/block-access/${employeeId}`, {
      method: "POST",
      headers: this.getHeaders(),
      body: JSON.stringify({ reason }),
    });
    return response.json();
  }

  async shutdownPC(employeeId: string, reason = "Security protocol") {
    const response = await fetch(`${this.baseUrl}/shutdown/${employeeId}`, {
      method: "POST",
      headers: this.getHeaders(),
      body: JSON.stringify({ reason }),
    });
    return response.json();
  }

  async getActionHistory(employeeId: string) {
    const response = await fetch(`${this.baseUrl}/history/${employeeId}`, {
      headers: this.getHeaders(),
    });
    return response.json();
  }
}

export const adminActions = new AdminActionsService();
