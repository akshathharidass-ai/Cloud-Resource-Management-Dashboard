import { useEffect, useState } from "react";
import api from "./axiosapi";
import "./App.css";

// Extract a useful error message from an API response
const getErrorMessage = (error, fallback) => {
  return (
    error.response?.data?.detail ||
    error.response?.data?.message ||
    error.message ||
    fallback
  );
};

function App() {
  // EC2 states
  const [instances, setInstances] = useState([]);
  const [ec2Loading, setEc2Loading] = useState(true);
  const [ec2Error, setEc2Error] = useState("");

  // S3 states
  const [buckets, setBuckets] = useState([]);
  const [s3Loading, setS3Loading] = useState(true);
  const [s3Error, setS3Error] = useState("");

  // S3 pagination states
  const [s3CurrentPage, setS3CurrentPage] = useState(1);
  const [s3ItemsPerPage, setS3ItemsPerPage] = useState(15);

  // RDS pagination states
  const [rdsCurrentPage, setRdsCurrentPage] = useState(1);
  const [rdsItemsPerPage, setRdsItemsPerPage] = useState(15);

  // RDS states
  const [databases, setDatabases] = useState([]);
  const [rdsLoading, setRdsLoading] = useState(true);
  const [rdsError, setRdsError] = useState("");

  // CloudWatch states
  const [cpuMetrics, setCpuMetrics] = useState([]);
  const [cpuLoading, setCpuLoading] = useState(false);
  const [instanceId, setInstanceId] = useState("");
  const [cpuError, setCpuError] = useState("");
  const [cpuSearched, setCpuSearched] = useState(false);
  const [cpuHours, setCpuHours] = useState("1");

  // AWS Region state
  const [selectedRegion, setSelectedRegion] = useState("ap-southeast-2");

  // Backend and refresh states
  const [backendStatus, setBackendStatus] = useState("Checking...");
  const [refreshing, setRefreshing] = useState(false);

  // Fetch resources whenever the selected region changes
  useEffect(() => {
    let cancelled = false;

    const fetchResources = async () => {
      setEc2Loading(true);
      setS3Loading(true);
      setRdsLoading(true);

      setEc2Error("");
      setS3Error("");
      setRdsError("");

      // Check backend health
      try {
        const response = await api.get("/health");

        if (!cancelled) {
          setBackendStatus(response.data.status);
        }
      } catch (error) {
        if (!cancelled) {
          console.error("Backend connection failed:", error);
          setBackendStatus("Unavailable");
        }
      }

      // Fetch EC2 instances
      try {
        const response = await api.get("/ec2/instances", {
          params: {
            region: selectedRegion,
          },
        });

        if (!cancelled) {
          setInstances(response.data.instances || []);
        }
      } catch (error) {
        if (!cancelled) {
          console.error("EC2 error:", error);
          setInstances([]);

          setEc2Error(getErrorMessage(error, "Unable to load EC2 instances."));
        }
      } finally {
        if (!cancelled) {
          setEc2Loading(false);
        }
      }

      // Fetch S3 buckets
      try {
        const response = await api.get("/s3/buckets");

        if (!cancelled) {
          setBuckets(response.data.buckets || []);
        }
      } catch (error) {
        if (!cancelled) {
          console.error("S3 error:", error);
          setBuckets([]);

          setS3Error(getErrorMessage(error, "Unable to load S3 buckets."));
        }
      } finally {
        if (!cancelled) {
          setS3Loading(false);
        }
      }

      // Fetch RDS databases
      try {
        const response = await api.get("/rds/instances", {
          params: {
            region: selectedRegion,
          },
        });

        if (!cancelled) {
          setDatabases(response.data.databases || []);
        }
      } catch (error) {
        if (!cancelled) {
          console.error("RDS error:", error);
          setDatabases([]);

          setRdsError(getErrorMessage(error, "Unable to load RDS databases."));
        }
      } finally {
        if (!cancelled) {
          setRdsLoading(false);
        }
      }
    };

    fetchResources();

    return () => {
      cancelled = true;
    };
  }, [selectedRegion]);

  // Count running EC2 instances
  const runningInstances = instances.filter(
    (instance) => instance.state === "running",
  ).length;

  // S3 pagination calculations
  const totalS3Pages = Math.max(1, Math.ceil(buckets.length / s3ItemsPerPage));

  const s3StartIndex = (s3CurrentPage - 1) * s3ItemsPerPage;

  const s3EndIndex = s3StartIndex + s3ItemsPerPage;

  const currentS3Buckets = buckets.slice(s3StartIndex, s3EndIndex);

  // RDS pagination calculations
  const totalRdsPages = Math.max(
    1,
    Math.ceil(databases.length / rdsItemsPerPage),
  );

  const rdsStartIndex = (rdsCurrentPage - 1) * rdsItemsPerPage;

  const rdsEndIndex = rdsStartIndex + rdsItemsPerPage;

  const currentRdsDatabases = databases.slice(rdsStartIndex, rdsEndIndex);

  // Reset RDS pagination when region or page size changes
  useEffect(() => {
    setRdsCurrentPage(1);
  }, [selectedRegion, rdsItemsPerPage]);

  // Keep current page valid when database count changes
  useEffect(() => {
    if (rdsCurrentPage > totalRdsPages) {
      setRdsCurrentPage(totalRdsPages);
    }
  }, [rdsCurrentPage, totalRdsPages]);

  // Reset S3 pagination when the region or page size changes
  useEffect(() => {
    setS3CurrentPage(1);
  }, [selectedRegion, s3ItemsPerPage]);

  // Keep the current page valid if the bucket count changes after refresh
  useEffect(() => {
    if (s3CurrentPage > totalS3Pages) {
      setS3CurrentPage(totalS3Pages);
    }
  }, [s3CurrentPage, totalS3Pages]);

  // Calculate CloudWatch CPU statistics
  const averageCpu =
    cpuMetrics.length > 0
      ? cpuMetrics.reduce(
          (total, metric) => total + Number(metric.cpu_utilization),
          0,
        ) / cpuMetrics.length
      : 0;

  const highestCpu =
    cpuMetrics.length > 0
      ? Math.max(...cpuMetrics.map((metric) => Number(metric.cpu_utilization)))
      : 0;

  const totalDatapoints = cpuMetrics.length;

  // Fetch CloudWatch CPU metrics
  const fetchCpuMetrics = async () => {
    const trimmedInstanceId = instanceId.trim();

    if (!trimmedInstanceId) {
      setCpuError("Please enter an EC2 Instance ID.");
      setCpuMetrics([]);
      setCpuSearched(false);
      return;
    }

    setCpuLoading(true);
    setCpuError("");
    setCpuMetrics([]);
    setCpuSearched(false);

    try {
      const response = await api.get(
        `/cloudwatch/cpu/${encodeURIComponent(trimmedInstanceId)}`,
        {
          params: {
            region: selectedRegion,
            hours: cpuHours,
          },
        },
      );

      setCpuMetrics(response.data.datapoints || []);
      setCpuSearched(true);
    } catch (error) {
      console.error("CloudWatch error:", error);

      setCpuError(getErrorMessage(error, "Unable to fetch CPU metrics."));
    } finally {
      setCpuLoading(false);
    }
  };

  // Refresh all dashboard resources independently
  const refreshDashboard = async () => {
    setRefreshing(true);

    setEc2Loading(true);
    setS3Loading(true);
    setRdsLoading(true);

    setEc2Error("");
    setS3Error("");
    setRdsError("");

    // Promise.allSettled allows each service to succeed or fail independently
    const results = await Promise.allSettled([
      api.get("/ec2/instances", {
        params: {
          region: selectedRegion,
        },
      }),

      api.get("/s3/buckets"),

      api.get("/rds/instances", {
        params: {
          region: selectedRegion,
        },
      }),
    ]);

    // EC2 result
    if (results[0].status === "fulfilled") {
      setInstances(results[0].value.data.instances || []);
    } else {
      setInstances([]);

      setEc2Error(
        getErrorMessage(results[0].reason, "Unable to load EC2 instances."),
      );
    }

    setEc2Loading(false);

    // S3 result
    if (results[1].status === "fulfilled") {
      setBuckets(results[1].value.data.buckets || []);
    } else {
      setBuckets([]);

      setS3Error(
        getErrorMessage(results[1].reason, "Unable to load S3 buckets."),
      );
    }

    setS3Loading(false);

    // RDS result
    if (results[2].status === "fulfilled") {
      setDatabases(results[2].value.data.databases || []);
    } else {
      setDatabases([]);

      setRdsError(
        getErrorMessage(results[2].reason, "Unable to load RDS databases."),
      );
    }

    setRdsLoading(false);
    setRefreshing(false);

    console.log(`Dashboard refresh completed for region: ${selectedRegion}`);
  };

  return (
    <div className="dashboard">
      {/* Sidebar */}
      <aside className="sidebar">
        <h2>CloudMonitor</h2>

        <nav>
          <a className="active" href="#">
            Overview
          </a>

          <a href="#">EC2 Instances</a>
          <a href="#">S3 Buckets</a>
          <a href="#">RDS Databases</a>
          <a href="#">Monitoring</a>
          <a href="#">Settings</a>
        </nav>
      </aside>

      {/* Main Content */}
      <main className="main-content">
        {/* Project Information */}
        <section className="resource-section">
          <h2>Project Information</h2>

          <div className="summary-cards">
            <div className="card">
              <h3>Project</h3>
              <p>CloudMonitor</p>
            </div>

            <div className="card">
              <h3>AWS Region</h3>
              <p>{selectedRegion}</p>
            </div>

            <div className="card">
              <h3>Monitored Services</h3>
              <p>4</p>
            </div>

            <div className="card">
              <h3>Version</h3>
              <p>1.0.0</p>
            </div>
          </div>
        </section>

        {/* Header */}
        <header className="topbar">
          <h1>Cloud Resource Dashboard</h1>

          <div className="region-controls">
            <label htmlFor="aws-region">AWS Region:</label>

            <select
              id="aws-region"
              value={selectedRegion}
              onChange={(e) => setSelectedRegion(e.target.value)}
            >
              <option value="ap-southeast-2">Asia Pacific (Sydney)</option>

              <option value="us-east-1">US East (N. Virginia)</option>

              <option value="us-west-2">US West (Oregon)</option>

              <option value="ap-south-1">Asia Pacific (Mumbai)</option>
            </select>

            <span>Backend: {backendStatus}</span>
          </div>

          <button onClick={refreshDashboard} disabled={refreshing}>
            {refreshing ? "Refreshing..." : "Refresh Dashboard"}
          </button>
        </header>

        {/* Summary Cards */}
        <section className="summary-cards">
          <div className="card">
            <h3>EC2 Instances</h3>
            <p>{ec2Loading ? "..." : ec2Error ? "Error" : instances.length}</p>
          </div>

          <div className="card">
            <h3>S3 Buckets</h3>
            <p>{s3Loading ? "..." : s3Error ? "Error" : buckets.length}</p>
          </div>

          <div className="card">
            <h3>RDS Databases</h3>
            <p>{rdsLoading ? "..." : rdsError ? "Error" : databases.length}</p>
          </div>

          <div className="card">
            <h3>Running Instances</h3>
            <p>{ec2Loading ? "..." : ec2Error ? "Error" : runningInstances}</p>
          </div>
        </section>

        {/* EC2 Resource Table */}
        <section className="resource-section">
          <h2>EC2 Resource Overview</h2>

          <table>
            <thead>
              <tr>
                <th>Instance ID</th>
                <th>Instance Type</th>
                <th>State</th>
                <th>Region</th>
              </tr>
            </thead>

            <tbody>
              {ec2Loading ? (
                <tr>
                  <td colSpan="4">Loading EC2 instances...</td>
                </tr>
              ) : ec2Error ? (
                <tr>
                  <td colSpan="4" className="error-message">
                    Unable to load EC2 instances: {ec2Error}
                  </td>
                </tr>
              ) : instances.length > 0 ? (
                instances.map((instance) => (
                  <tr key={instance.instance_id}>
                    <td>{instance.instance_id}</td>
                    <td>{instance.instance_type}</td>
                    <td>{instance.state}</td>
                    <td>{instance.region}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="4">No EC2 instances found</td>
                </tr>
              )}
            </tbody>
          </table>
        </section>

        {/* S3 Bucket Table */}
        <section className="resource-section">
          <h2>S3 Bucket Overview</h2>

          <table>
            <thead>
              <tr>
                <th>Bucket Name</th>
                <th>Creation Date</th>
              </tr>
            </thead>

            <tbody>
              {s3Loading ? (
                <tr>
                  <td colSpan="2">Loading S3 buckets...</td>
                </tr>
              ) : s3Error ? (
                <tr>
                  <td colSpan="2" className="error-message">
                    Unable to load S3 buckets: {s3Error}
                  </td>
                </tr>
              ) : currentS3Buckets.length > 0 ? (
                currentS3Buckets.map((bucket) => (
                  <tr key={bucket.bucket_name}>
                    <td>{bucket.bucket_name}</td>
                    <td>{new Date(bucket.creation_date).toLocaleString()}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="2">No S3 buckets found</td>
                </tr>
              )}
            </tbody>
          </table>

          {/* S3 Pagination Controls */}
          {!s3Loading && !s3Error && buckets.length > 0 && (
            <div className="monitoring-controls pagination-controls">
              <span>
                Showing {s3StartIndex + 1}–
                {Math.min(s3EndIndex, buckets.length)} of {buckets.length}{" "}
                buckets
              </span>

              <label htmlFor="s3-items-per-page">Records per page:</label>

              <select
                id="s3-items-per-page"
                value={s3ItemsPerPage}
                onChange={(e) => setS3ItemsPerPage(Number(e.target.value))}
              >
                <option value={5}>5</option>
                <option value={10}>10</option>
                <option value={15}>15</option>
                <option value={20}>20</option>
              </select>

              <button
                type="button"
                onClick={() =>
                  setS3CurrentPage((page) => Math.max(1, page - 1))
                }
                disabled={s3CurrentPage <= 1}
              >
                Previous
              </button>

              <span>
                Page {s3CurrentPage} of {totalS3Pages}
              </span>

              <button
                type="button"
                onClick={() =>
                  setS3CurrentPage((page) => Math.min(totalS3Pages, page + 1))
                }
                disabled={s3CurrentPage >= totalS3Pages}
              >
                Next
              </button>
            </div>
          )}
        </section>

        {/* RDS Database Table */}
        <section className="resource-section">
          <h2>RDS Database Overview</h2>

          <table>
            <thead>
              <tr>
                <th>Database Identifier</th>
                <th>Engine</th>
                <th>Status</th>
                <th>Instance Class</th>
                <th>Region</th>
              </tr>
            </thead>

            <tbody>
              {rdsLoading ? (
                <tr>
                  <td colSpan="5">Loading RDS databases...</td>
                </tr>
              ) : rdsError ? (
                <tr>
                  <td colSpan="5" className="error-message">
                    Unable to load RDS databases: {rdsError}
                  </td>
                </tr>
              ) : currentRdsDatabases.length > 0 ? (
                currentRdsDatabases.map((database) => (
                  <tr key={database.db_identifier}>
                    <td>{database.db_identifier}</td>
                    <td>{database.engine}</td>
                    <td>{database.status}</td>
                    <td>{database.instance_class}</td>
                    <td>{database.region}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="5">No RDS databases found</td>
                </tr>
              )}
            </tbody>
          </table>




          {/* RDS Pagination Controls */}
{!rdsLoading && !rdsError && databases.length > 0 && (
  <div className="monitoring-controls pagination-controls">
    <span>
      Showing {rdsStartIndex + 1}–
      {Math.min(rdsEndIndex, databases.length)} of{" "}
      {databases.length} databases
    </span>

    <label htmlFor="rds-items-per-page">
      Records per page:
    </label>

    <select
      id="rds-items-per-page"
      value={rdsItemsPerPage}
      onChange={(e) =>
        setRdsItemsPerPage(Number(e.target.value))
      }
    >
      <option value={5}>5</option>
      <option value={10}>10</option>
      <option value={15}>15</option>
      <option value={20}>20</option>
    </select>

    <button
      type="button"
      onClick={() =>
        setRdsCurrentPage((page) => Math.max(1, page - 1))
      }
      disabled={rdsCurrentPage <= 1}
    >
      Previous
    </button>

    <span>
      Page {rdsCurrentPage} of {totalRdsPages}
    </span>

    <button
      type="button"
      onClick={() =>
        setRdsCurrentPage((page) =>
          Math.min(totalRdsPages, page + 1)
        )
      }
      disabled={rdsCurrentPage >= totalRdsPages}
    >
      Next
    </button>
  </div>
)}
        </section>

        {/* CloudWatch CPU Monitoring */}
        <section className="resource-section">
          <h2>CloudWatch CPU Monitoring</h2>

          <div className="monitoring-controls">
            {/* EC2 Instance ID */}
            <input
              type="text"
              placeholder="Enter EC2 Instance ID"
              value={instanceId}
              onChange={(e) => {
                setInstanceId(e.target.value);
                setCpuMetrics([]);
                setCpuError("");
                setCpuSearched(false);
              }}
            />

            {/* CPU Time Range */}
            <select
              value={cpuHours}
              onChange={(e) => setCpuHours(e.target.value)}
            >
              <option value="1">Last 1 Hour</option>

              <option value="3">Last 3 Hours</option>

              <option value="6">Last 6 Hours</option>

              <option value="12">Last 12 Hours</option>

              <option value="24">Last 24 Hours</option>
            </select>

            {/* Fetch CPU Metrics Button */}
            <button onClick={fetchCpuMetrics} disabled={cpuLoading}>
              {cpuLoading ? "Loading..." : "Fetch CPU Metrics"}
            </button>
          </div>

          {/* Loading Message */}
          {cpuLoading && <p>Loading CPU metrics...</p>}

          {/* Error Message */}
          {cpuError && <p className="error-message">{cpuError}</p>}

          {/* Empty Metrics Message */}
          {!cpuLoading && cpuSearched && cpuMetrics.length === 0 && (
            <p>No CPU metrics found for this EC2 instance.</p>
          )}

          {/* CPU Statistics */}
          {!cpuLoading && cpuMetrics.length > 0 && (
            <>
              <div className="summary-cards">
                <div className="card">
                  <h3>Average CPU</h3>
                  <p>{averageCpu.toFixed(2)}%</p>
                </div>

                <div className="card">
                  <h3>Highest CPU</h3>
                  <p>{highestCpu.toFixed(2)}%</p>
                </div>

                <div className="card">
                  <h3>Total Data Points</h3>
                  <p>{totalDatapoints}</p>
                </div>
              </div>

              {/* CPU Metrics Table */}
              <table>
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>CPU Utilization (%)</th>
                  </tr>
                </thead>

                <tbody>
                  {cpuMetrics.map((metric, index) => (
                    <tr key={`${metric.timestamp}-${index}`}>
                      <td>{new Date(metric.timestamp).toLocaleString()}</td>

                      <td>{Number(metric.cpu_utilization).toFixed(2)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {/* Initial Message */}
          {!cpuLoading && !cpuSearched && !cpuError && (
            <p>Enter an EC2 instance ID to view CPU metrics.</p>
          )}
        </section>
      </main>
    </div>
  );
}

export default App;
