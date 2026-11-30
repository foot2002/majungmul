# Local RDS tunnel via EC2 (keeps this window open).
# Prerequisite: SSH (TCP 22) to the EC2 host must work from this PC.
# Then Vite .env should use:
#   DATABASE_URL=postgresql://USER:PASS@127.0.0.1:5433/majungmul_dev?sslmode=require

$ErrorActionPreference = "Stop"
$key = "G:\work\WiseIn\aws_key\majungmul_server_key.pem"
$ec2 = "ec2-user@ec2-16-208-56-91.ap-northeast-3.compute.amazonaws.com"
$rds = "majungmuldb.cav6wiwhibh6.ap-northeast-3.rds.amazonaws.com"

Write-Host "Testing SSH port 22..."
$probe = Test-NetConnection "ec2-16-208-56-91.ap-northeast-3.compute.amazonaws.com" -Port 22 -WarningAction SilentlyContinue
if (-not $probe.TcpTestSucceeded) {
  Write-Host "Port 22 failed. Use mobile hotspot or open SG for your public IP, then retry."
  exit 1
}

Write-Host "Starting tunnel 127.0.0.1:5433 -> ${rds}:5432"
Write-Host "Leave this window open. Check http://localhost:8080/api/health/db"
ssh -i $key -o ServerAliveInterval=30 -N -L "5433:${rds}:5432" $ec2
