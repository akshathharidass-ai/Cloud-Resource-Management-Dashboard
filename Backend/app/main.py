
from fastapi import FastAPI, Query, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from app.aws_config import get_aws_client

from botocore.exceptions import ClientError, BotoCoreError

from datetime import datetime, timedelta, timezone


# --------------------------------------------------
# FASTAPI APPLICATION
# --------------------------------------------------

app = FastAPI(
    title="Cloud Resource Management Dashboard",
    description="Monitor AWS cloud resources through a centralized dashboard",
    version="1.0.0",
)


# --------------------------------------------------
# CORS CONFIGURATION
# --------------------------------------------------

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# --------------------------------------------------
# AWS ERROR HANDLING
# --------------------------------------------------

def handle_aws_error(error, resource_name):

    error_code = error.response.get(
        "Error", {}
    ).get("Code", "UnknownError")

    if error_code in [
        "AccessDenied",
        "AccessDeniedException",
        "UnauthorizedOperation",
        "AuthFailure",
        "Forbidden",
    ]:
        raise HTTPException(
            status_code=403,
            detail=f"AWS permission denied while accessing {resource_name}. "
                   "Please check your IAM permissions or AWS organization policies."
        )

    elif error_code in [
        "InvalidRegion",
        "InvalidParameterValue",
        "InvalidParameterCombination",
        "InvalidAction",
    ]:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid AWS request for {resource_name}. "
                   "Please check the selected region and request parameters."
        )

    elif error_code in [
        "Throttling",
        "ThrottlingException",
        "RequestLimitExceeded",
        "ServiceUnavailable",
        "InternalError",
        "RequestTimeout",
    ]:
        raise HTTPException(
            status_code=503,
            detail=f"AWS service is temporarily unavailable for {resource_name}. "
                   "Please try again later."
        )

    else:
        raise HTTPException(
            status_code=502,
            detail=f"Unable to retrieve {resource_name} from AWS. "
                   f"AWS error code: {error_code}"
        )


def handle_aws_connection_error(error, resource_name):

    print(
        f"AWS ERROR: {resource_name} | "
        f"{type(error).__name__} | {error!r}"
    )

    raise HTTPException(
        status_code=503,
        detail=f"Unable to connect to AWS while accessing {resource_name}."
    )

# --------------------------------------------------
# ROOT ENDPOINT
# --------------------------------------------------

@app.get("/")
def root():

    return {
        "message": "Cloud Resource Management API is running"
    }


# --------------------------------------------------
# HEALTH CHECK
# --------------------------------------------------

@app.get("/health")
def health_check():

    return {
        "status": "healthy"
    }


# --------------------------------------------------
# EC2 INSTANCES
# --------------------------------------------------


@app.get("/ec2/instances")
def get_ec2_instances(
    region: str = Query(default="ap-southeast-2")
):
    try:
        ec2 = get_aws_client("ec2", region)

        response = ec2.describe_instances()

        instances = []

        for reservation in response["Reservations"]:
            for instance in reservation["Instances"]:

                placement = instance.get("Placement", {})

                instances.append({
                    "instance_id": instance["InstanceId"],
                    "instance_type": instance["InstanceType"],
                    "state": instance["State"]["Name"],
                    "availability_zone": placement.get(
                        "AvailabilityZone", "N/A"
                    ),
                    "private_ip": instance.get(
                        "PrivateIpAddress", "N/A"
                    ),
                    "public_ip": instance.get(
                        "PublicIpAddress", "N/A"
                    ),
                    "launch_time": (
                        instance["LaunchTime"].isoformat()
                        if instance.get("LaunchTime")
                        else None
                    ),
                    "region": region
                })

        return {
            "total": len(instances),
            "instances": instances
        }

    except ClientError as error:
        handle_aws_error(error, "EC2 instances")

    except BotoCoreError as error:
        handle_aws_connection_error(error, "EC2 instances")



# --------------------------------------------------
# S3 BUCKETS
# --------------------------------------------------

@app.get("/s3/buckets")
def get_s3_buckets(
    region: str = Query(default="ap-southeast-2")
):

    try:

        s3 = get_aws_client("s3", region)

        response = s3.list_buckets()

        buckets = []

        for bucket in response.get("Buckets", []):

            buckets.append({
                "bucket_name": bucket["Name"],
                "creation_date": bucket["CreationDate"].isoformat()
            })

        return {
            "total": len(buckets),
            "buckets": buckets
        }

    except ClientError as error:
        handle_aws_error(error, "S3 buckets")

    except BotoCoreError as error:
        handle_aws_connection_error(error, "S3 buckets")


# --------------------------------------------------
# RDS DATABASES
# --------------------------------------------------

@app.get("/rds/instances")
def get_rds_instances(
    region: str = Query(default="ap-southeast-2")
):

    try:

        rds = get_aws_client("rds", region)

        response = rds.describe_db_instances()

        databases = []

        for db in response.get("DBInstances", []):

            databases.append({
                "db_identifier": db["DBInstanceIdentifier"],
                "engine": db["Engine"],
                "status": db["DBInstanceStatus"],
                "instance_class": db["DBInstanceClass"],
                "region": region
            })

        return {
            "total": len(databases),
            "databases": databases
        }

    except ClientError as error:
        handle_aws_error(error, "RDS databases")

    except BotoCoreError as error:
        handle_aws_connection_error(error, "RDS databases")


# --------------------------------------------------
# CLOUDWATCH CPU MONITORING
# --------------------------------------------------


@app.get("/cloudwatch/cpu/{instance_id}")
def get_cpu_metrics(
    instance_id: str,
    region: str = Query(default="ap-southeast-2"),
    hours: int = Query(default=1, ge=1, le=24)
):
    try:
        cloudwatch = get_aws_client("cloudwatch", region)

        end_time = datetime.now(timezone.utc)

        # Calculate the selected monitoring time range
        start_time = end_time - timedelta(hours=hours)

        response = cloudwatch.get_metric_statistics(
            Namespace="AWS/EC2",
            MetricName="CPUUtilization",
            Dimensions=[
                {
                    "Name": "InstanceId",
                    "Value": instance_id
                }
            ],
            StartTime=start_time,
            EndTime=end_time,
            Period=300,
            Statistics=["Average"]
        )

        metrics = []

        for datapoint in response["Datapoints"]:
            metrics.append({
                "timestamp": datapoint["Timestamp"].isoformat(),
                "cpu_utilization": datapoint["Average"]
            })

        metrics.sort(
            key=lambda item: item["timestamp"]
        )

        return {
            "instance_id": instance_id,
            "region": region,
            "time_range_hours": hours,
            "metric": "CPUUtilization",
            "unit": "Percent",
            "total_datapoints": len(metrics),
            "datapoints": metrics
        }

    except ClientError as error:
        handle_aws_error(error, "CloudWatch CPU metrics")

    except BotoCoreError as error:
        handle_aws_connection_error(error, "CloudWatch CPU metrics")




# --------------------------------------------------
# CLOUD RESOURCE MONITORING STATISTICS
# --------------------------------------------------

@app.get("/monitoring/statistics")
def get_monitoring_statistics(
    region: str = Query(default="ap-southeast-2")
):

    try:

        # Initialize AWS clients
        ec2 = get_aws_client("ec2", region)
        s3 = get_aws_client("s3", region)
        rds = get_aws_client("rds", region)

        # Retrieve EC2 instances
        ec2_response = ec2.describe_instances()

        instances = []

        for reservation in ec2_response["Reservations"]:
            for instance in reservation["Instances"]:
                instances.append(instance)

        total_ec2 = len(instances)

        running_ec2 = sum(
            1 for instance in instances
            if instance["State"]["Name"] == "running"
        )

        stopped_ec2 = sum(
            1 for instance in instances
            if instance["State"]["Name"] == "stopped"
        )

        # Retrieve S3 buckets
        s3_response = s3.list_buckets()

        total_s3 = len(
            s3_response.get("Buckets", [])
        )

        # Retrieve RDS databases
        rds_response = rds.describe_db_instances()

        databases = rds_response.get("DBInstances", [])

        total_rds = len(databases)

        available_rds = sum(
            1 for db in databases
            if db["DBInstanceStatus"] == "available"
        )

        stopped_rds = sum(
            1 for db in databases
            if db["DBInstanceStatus"] == "stopped"
        )

        # Return monitoring statistics
        return {
            "region": region,

            "ec2": {
                "total": total_ec2,
                "running": running_ec2,
                "stopped": stopped_ec2
            },

            "s3": {
                "total": total_s3
            },

            "rds": {
                "total": total_rds,
                "available": available_rds,
                "stopped": stopped_rds
            }
        }

    except ClientError as error:
        handle_aws_error(
            error,
            "Cloud resource statistics"
        )

    except BotoCoreError as error:
        handle_aws_connection_error(
            error,
            "Cloud resource statistics"
        )
