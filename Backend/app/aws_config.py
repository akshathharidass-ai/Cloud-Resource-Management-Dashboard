
import boto3

AWS_REGION = "ap-southeast-2"

def get_aws_client(service_name, region_name=AWS_REGION):
    client = boto3.client(
        service_name,
        region_name=region_name
    )

    return client
