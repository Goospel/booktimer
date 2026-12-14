# AWS 배포 가이드 — ECS Fargate + ALB + RDS (구 아키텍처)

> ⚠️ **이 문서는 구 아키텍처다.** 2026-07-28부터 **EC2 단일 인스턴스**로 이전 중이며,
> 현행 정본은 **[deploy-ec2.md](deploy-ec2.md)** 다.
> 🛑 **2026-08-03: ALB·타깃그룹·ECS 서비스/클러스터·RDS를 전부 삭제했다.** 아래 리소스 생성·운영
> 절차는 **더 이상 실재하는 인프라를 설명하지 않으니 그대로 따라 하지 말 것**(롤백 경로도 함께 사라졌다).
> RDS 최종 스냅샷 `booktimer-db-final-20260803`과 ECS 시절 역할(`ecsTaskExecutionRole`)·배포 역할의 ECS·autoscaling 권한·secret
> `ECS_CLUSTER`·`ECS_SERVICE`도 2026-12-05 지웠다 — 이 문서의 어떤 자원도 이제 계정에 없다.
> 그럼에도 이 문서를 지우지 않는 이유는 SSM 파라미터 목록·SES 설정처럼 **지금도 유효한 지식**이
> 섞여 있어서다 — 읽을 때 "ECS/ALB/RDS 부분은 역사"라고 구분해서 볼 것.
> 배경: 크레딧 고갈로 원가 월 ~$100이 드러남 → EC2 1대(월 ~$30)로 전환. `plan.md` §ECS→EC2 이전.

> BookTimer를 **ECS Fargate**로 배포하기 위한 AWS 리소스 생성 체크리스트.
> 이 문서는 **사용자가 직접 콘솔/CLI로 실행**하는 단계다. CI/CD 워크플로(자동 배포)는 Phase 2.
> 명령은 **AWS CLI v2** 기준이며, 콘솔로 해도 동일한 설정값을 쓰면 된다.

## 목표 아키텍처

```
GitHub Actions ──(OIDC)──▶ ECR(이미지) ──▶ ECS Fargate(태스크)
                                              │
인터넷 ─▶ ALB(80) ─▶ 타깃그룹(8080) ─▶ ECS 태스크 ─▶ RDS MySQL(3306)
                                              └─ 로그 ─▶ CloudWatch
                          시크릿(DB접속) ◀─ SSM Parameter Store
```

- **컴퓨트**: ECS Fargate (서버 관리 없음, desired=1 자동 복구)
- **인그레스**: ALB → 타깃그룹(IP 타입, 8080) — 안정적 DNS, `/actuator/health` 헬스체크
- **시크릿**: SSM Parameter Store(SecureString) → 태스크 실행역할이 읽어 env 주입
- **인증**: GitHub OIDC 역할(장기 키 저장 X)

> ⚠️ **비용**: Fargate(0.25vCPU/0.5GB 24/7 ≈ 월 $10 안팎) + ALB(≈ 월 $16) + RDS(db.t3.micro 프리티어 12개월). **프리티어 아닌 항목 있음** — 다 써보면 맨 아래 **teardown** 순서대로 정리하세요. 가격은 리전·시점 따라 변하니 콘솔에서 확인.

---

## 어디서 실행하나 — 명령의 정체와 셸

이 가이드의 명령은 **내 터미널(셸)에서 실행**한다. "AWS 전용 터미널" 같은 건 없고, 명령 종류가 섞여 있다:

| 명령 | 정체 | 작용 |
|---|---|---|
| `aws ec2 ...`, `aws rds ...`, `aws ecs ...` | **AWS CLI** | 로컬에서 실행 → 인터넷으로 **AWS 계정에 리소스 생성/조회** |
| `docker build/push/login` | **Docker CLI** | 로컬에서 이미지 빌드 → ECR push |
| `export`, `sed`, `cat <<JSON`, `$(...)` | **셸 문법** | 순수 로컬 — 변수/임시 파일 만드는 보조 |

즉 AWS CLI는 **로컬에서 돌지만 효과는 클라우드**다. `aws configure`로 넣은 자격증명으로 AWS API를 호출한다.

> ⚠️ **셸 주의 (Windows)**: 아래 명령은 **bash 문법**(`export`/`sed`/히어독/`$(...)`)이다. **PowerShell에 그대로 붙이면 깨진다.** 다음 중 하나에서 실행:
>
> 1. **AWS CloudShell (추천)** — AWS 콘솔 우측 상단 터미널 아이콘. 브라우저 안 bash 셸로 **AWS CLI 설치·자격증명이 자동**. 로컬 셋업 0, 이 명령들을 그대로 붙여넣으면 된다.
> 2. **Git Bash / WSL** — 로컬 bash. AWS CLI 설치 + `aws configure` 후 실행.
>
> PowerShell만 쓰겠다면 `export`→`$env:`, 히어독→파일, `sed` 부재 등을 직접 바꿔야 해 번거롭다.

---

## 0. 사전 준비

```bash
# AWS CLI 설치 확인 + 자격증명(관리자급 IAM 사용자/SSO)으로 로그인
aws --version
aws configure        # 또는 aws sso login

# 이 가이드에서 쓸 변수 (셸에 export 해두면 이후 명령에 그대로 쓰임)
export AWS_REGION=ap-northeast-2          # 서울. 원하는 리전으로
export ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
export APP=booktimer
echo "Account=$ACCOUNT_ID Region=$AWS_REGION"

# 기본 VPC와 서브넷(간단하게 기본 VPC 사용)
export VPC_ID=$(aws ec2 describe-vpcs --filters Name=isDefault,Values=true \
  --query 'Vpcs[0].VpcId' --output text --region $AWS_REGION)
export SUBNETS=$(aws ec2 describe-subnets --filters Name=vpc-id,Values=$VPC_ID \
  --query 'Subnets[].SubnetId' --output text --region $AWS_REGION)
echo "VPC=$VPC_ID Subnets=$SUBNETS"
```

> GitHub 저장소 식별자도 메모: `OWNER/REPO` = `Goospel/booktimer` (OIDC 신뢰정책에 사용).

---

## 1. 보안그룹 3개 (계층 방화벽)

규칙: 인터넷 → **alb-sg**(80) → **ecs-sg**(8080) → **rds-sg**(3306). 각 계층은 바로 앞 계층에서만 받는다.

```bash
# 생성
export ALB_SG=$(aws ec2 create-security-group --group-name $APP-alb-sg \
  --description "ALB ingress" --vpc-id $VPC_ID --region $AWS_REGION --query GroupId --output text)
export ECS_SG=$(aws ec2 create-security-group --group-name $APP-ecs-sg \
  --description "ECS task" --vpc-id $VPC_ID --region $AWS_REGION --query GroupId --output text)
export RDS_SG=$(aws ec2 create-security-group --group-name $APP-rds-sg \
  --description "RDS mysql" --vpc-id $VPC_ID --region $AWS_REGION --query GroupId --output text)

# 규칙: ALB는 인터넷에서 80
aws ec2 authorize-security-group-ingress --group-id $ALB_SG \
  --protocol tcp --port 80 --cidr 0.0.0.0/0 --region $AWS_REGION
# ECS는 ALB에서만 8080
aws ec2 authorize-security-group-ingress --group-id $ECS_SG \
  --protocol tcp --port 8080 --source-group $ALB_SG --region $AWS_REGION
# RDS는 ECS에서만 3306
aws ec2 authorize-security-group-ingress --group-id $RDS_SG \
  --protocol tcp --port 3306 --source-group $ECS_SG --region $AWS_REGION

echo "ALB_SG=$ALB_SG ECS_SG=$ECS_SG RDS_SG=$RDS_SG"
```

---

## 2. ECR 저장소

```bash
aws ecr create-repository --repository-name $APP \
  --image-scanning-configuration scanOnPush=true --region $AWS_REGION
# 이미지 URI: $ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/booktimer
```

---

## 3. RDS MySQL  *(생성에 ~10분 — 먼저 걸어두고 다음 단계 진행)*

```bash
# DB 마스터 비밀번호 — 직접 강한 값으로. (예시값 그대로 쓰지 말 것)
export DB_PASSWORD='CHANGE_me_strong_pw_123!'

aws rds create-db-instance \
  --db-instance-identifier $APP-db \
  --db-instance-class db.t3.micro \
  --engine mysql \
  --master-username admin \
  --master-user-password "$DB_PASSWORD" \
  --allocated-storage 20 \
  --db-name booktimer \
  --vpc-security-group-ids $RDS_SG \
  --no-publicly-accessible \
  --backup-retention-period 1 \
  --region $AWS_REGION

# 완료 대기 + 엔드포인트 확보
aws rds wait db-instance-available --db-instance-identifier $APP-db --region $AWS_REGION
export RDS_ENDPOINT=$(aws rds describe-db-instances --db-instance-identifier $APP-db \
  --query 'DBInstances[0].Endpoint.Address' --output text --region $AWS_REGION)
echo "RDS=$RDS_ENDPOINT"
```

> `--no-publicly-accessible` + rds-sg(ECS만 허용)이라 외부에서 직접 접속 불가 — 의도된 설계.

---

## 4. CloudWatch 로그 그룹

```bash
aws logs create-log-group --log-group-name /ecs/$APP --region $AWS_REGION
```

---

## 5. SSM Parameter Store — DB 접속 시크릿  *(RDS 엔드포인트 나온 뒤)*

```bash
aws ssm put-parameter --name /$APP/SPRING_DATASOURCE_URL --type SecureString \
  --value "jdbc:mysql://$RDS_ENDPOINT:3306/booktimer?useSSL=true&serverTimezone=UTC" --region $AWS_REGION
aws ssm put-parameter --name /$APP/SPRING_DATASOURCE_USERNAME --type SecureString \
  --value "admin" --region $AWS_REGION
aws ssm put-parameter --name /$APP/SPRING_DATASOURCE_PASSWORD --type SecureString \
  --value "$DB_PASSWORD" --region $AWS_REGION
```

> 시크릿은 여기(SSM)에만 둔다. **코드/이미지/리포에 절대 커밋 금지**(N-013).

---

## 6. IAM 역할

### 6-1. ECS 태스크 실행역할 (ecsTaskExecutionRole)

이미지 pull + SSM 시크릿 읽기 + 로그 쓰기 권한.

```bash
# 신뢰정책: ecs-tasks가 assume
cat > /tmp/ecs-trust.json <<'JSON'
{ "Version": "2012-10-17", "Statement": [{
  "Effect": "Allow", "Principal": { "Service": "ecs-tasks.amazonaws.com" },
  "Action": "sts:AssumeRole" }] }
JSON
aws iam create-role --role-name ecsTaskExecutionRole \
  --assume-role-policy-document file:///tmp/ecs-trust.json || echo "이미 있으면 무시"
aws iam attach-role-policy --role-name ecsTaskExecutionRole \
  --policy-arn arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy

# SSM 시크릿 읽기 인라인 정책 (기본 정책엔 없음)
cat > /tmp/ssm-read.json <<JSON
{ "Version": "2012-10-17", "Statement": [{
  "Effect": "Allow",
  "Action": ["ssm:GetParameters"],
  "Resource": "arn:aws:ssm:$AWS_REGION:$ACCOUNT_ID:parameter/$APP/*" }] }
JSON
aws iam put-role-policy --role-name ecsTaskExecutionRole \
  --policy-name booktimer-ssm-read --policy-document file:///tmp/ssm-read.json
```

> SecureString을 **기본 KMS 키(aws/ssm)** 로 암호화했다면 추가 kms 권한 없이도 `GetParameters`가 복호화한다. 커스텀 CMK를 썼다면 `kms:Decrypt`를 따로 허용해야 한다.

### 6-2. GitHub OIDC 자격증명 + 배포역할 (Phase 2 CI가 사용)

```bash
# OIDC 자격증명 공급자 (계정에 한 번만)
aws iam create-open-id-connect-provider \
  --url https://token.actions.githubusercontent.com \
  --client-id-list sts.amazonaws.com \
  --thumbprint-list 6938fd4d98bab03faadb97b34396831e3780aea1 || echo "이미 있으면 무시"

# 신뢰정책: 우리 레포의 Actions만 assume 가능
cat > /tmp/gh-trust.json <<JSON
{ "Version": "2012-10-17", "Statement": [{
  "Effect": "Allow",
  "Principal": { "Federated": "arn:aws:iam::$ACCOUNT_ID:oidc-provider/token.actions.githubusercontent.com" },
  "Action": "sts:AssumeRoleWithWebIdentity",
  "Condition": {
    "StringEquals": { "token.actions.githubusercontent.com:aud": "sts.amazonaws.com" },
    "StringLike": { "token.actions.githubusercontent.com:sub": "repo:Goospel/booktimer:*" }
  } }] }
JSON
aws iam create-role --role-name githubActionsDeployRole \
  --assume-role-policy-document file:///tmp/gh-trust.json

# 배포 권한: ECR push + ECS 배포 + PassRole(실행역할 넘기기) + 로그
cat > /tmp/gh-perms.json <<JSON
{ "Version": "2012-10-17", "Statement": [
  { "Effect": "Allow", "Action": [
      "ecr:GetAuthorizationToken","ecr:BatchCheckLayerAvailability",
      "ecr:InitiateLayerUpload","ecr:UploadLayerPart","ecr:CompleteLayerUpload",
      "ecr:PutImage","ecr:BatchGetImage","ecr:GetDownloadUrlForLayer"
    ], "Resource": "*" },
  { "Effect": "Allow", "Action": [
      "ecs:RegisterTaskDefinition","ecs:DescribeTaskDefinition",
      "ecs:UpdateService","ecs:DescribeServices"
    ], "Resource": "*" },
  { "Effect": "Allow", "Action": "iam:PassRole",
    "Resource": "arn:aws:iam::$ACCOUNT_ID:role/ecsTaskExecutionRole" }
] }
JSON
aws iam put-role-policy --role-name githubActionsDeployRole \
  --policy-name booktimer-deploy --policy-document file:///tmp/gh-perms.json

echo "DEPLOY_ROLE_ARN=arn:aws:iam::$ACCOUNT_ID:role/githubActionsDeployRole"   # Phase 2 시크릿에 사용
```

---

## 7. 부트스트랩 이미지 push (서비스가 뜰 첫 이미지)

ECS 서비스를 만들려면 ECR에 이미지가 하나 있어야 한다. 로컬에서 한 번 빌드·push:

```bash
aws ecr get-login-password --region $AWS_REGION | \
  docker login --username AWS --password-stdin $ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com

docker build -t $APP:bootstrap .
docker tag $APP:bootstrap $ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/$APP:latest
docker push $ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/$APP:latest
```

---

## 8. ALB + 타깃그룹 + 리스너

```bash
# ALB (퍼블릭 서브넷 2개 이상 필요 — 기본 VPC 서브넷 사용)
export ALB_ARN=$(aws elbv2 create-load-balancer --name $APP-alb \
  --subnets $SUBNETS --security-groups $ALB_SG --type application \
  --region $AWS_REGION --query 'LoadBalancers[0].LoadBalancerArn' --output text)

# 타깃그룹: IP 타입(Fargate awsvpc), 8080, 헬스체크 /actuator/health
export TG_ARN=$(aws elbv2 create-target-group --name $APP-tg \
  --protocol HTTP --port 8080 --vpc-id $VPC_ID --target-type ip \
  --health-check-path /actuator/health --health-check-interval-seconds 30 \
  --healthy-threshold-count 2 --region $AWS_REGION \
  --query 'TargetGroups[0].TargetGroupArn' --output text)

# 리스너: 80 → 타깃그룹
aws elbv2 create-listener --load-balancer-arn $ALB_ARN \
  --protocol HTTP --port 80 \
  --default-actions Type=forward,TargetGroupArn=$TG_ARN --region $AWS_REGION

export ALB_DNS=$(aws elbv2 describe-load-balancers --load-balancer-arns $ALB_ARN \
  --query 'LoadBalancers[0].DNSName' --output text --region $AWS_REGION)
echo "접속주소(배포 후): http://$ALB_DNS"
```

---

## 9. ECS 클러스터

```bash
aws ecs create-cluster --cluster-name $APP-cluster --region $AWS_REGION
```

---

## 10. 태스크 정의 등록

리포의 `deploy/task-definition.json`에서 `<ACCOUNT_ID>`/`<REGION>` 치환 후 등록:

```bash
sed -e "s/<ACCOUNT_ID>/$ACCOUNT_ID/g" -e "s/<REGION>/$AWS_REGION/g" \
  deploy/task-definition.json > /tmp/td.json
aws ecs register-task-definition --cli-input-json file:///tmp/td.json --region $AWS_REGION
```

---

## 11. ECS 서비스 생성

```bash
# 서브넷을 콤마구분으로 (CLI 형식)
export SUBNET_CSV=$(echo $SUBNETS | tr ' ' ',')

aws ecs create-service \
  --cluster $APP-cluster \
  --service-name $APP-service \
  --task-definition booktimer-task \
  --desired-count 1 \
  --launch-type FARGATE \
  --network-configuration "awsvpcConfiguration={subnets=[$SUBNET_CSV],securityGroups=[$ECS_SG],assignPublicIp=ENABLED}" \
  --load-balancers "targetGroupArn=$TG_ARN,containerName=booktimer,containerPort=8080" \
  --health-check-grace-period-seconds 120 \
  --region $AWS_REGION
```

> `assignPublicIp=ENABLED` — 기본 VPC 퍼블릭 서브넷에서 ECR/SSM에 닿으려면 필요(별도 NAT 없이).
> `grace-period 120` — Spring Boot 부팅 동안 ALB 헬스체크 실패로 죽이지 않도록 유예.

---

## 12. 검증

```bash
# 서비스 안정화 대기 (태스크가 RUNNING + 타깃 healthy)
aws ecs wait services-stable --cluster $APP-cluster --services $APP-service --region $AWS_REGION

# 헬스체크
curl -s http://$ALB_DNS/actuator/health      # {"status":"UP"} 기대
```

브라우저에서 `http://<ALB_DNS>/signup` → 가입 → 로그인 → 대시보드 → 측정 시작/종료까지 직접 확인.

문제 시: `aws logs tail /ecs/$APP --follow --region $AWS_REGION` 로 컨테이너 로그 확인.

---

## 12-1. 무중단 배포 설정 (deploymentConfiguration)

`create-service`에서 `--deployment-configuration`을 생략하면 새 태스크가 healthy 되기 전에
옛 태스크가 사라지는 공백(503)이 생길 수 있고, **circuit breaker(실패 시 자동 롤백)도 꺼져 있다**.
아래 설정을 적용하면 desiredCount=1이어도 무중단으로 롤링된다.

```bash
aws ecs update-service \
  --cluster $APP-cluster --service $APP-service \
  --deployment-configuration "maximumPercent=200,minimumHealthyPercent=100,deploymentCircuitBreaker={enable=true,rollback=true}" \
  --region $AWS_REGION
```

- `min=100/max=200` → 새 태스크를 **추가로** 띄워 ALB 헬스 통과 후에야 옛 태스크 드레인 → 항상 healthy ≥1.
- `circuitBreaker{enable,rollback}` → 새 태스크 안정화 실패 시 직전 안정 리비전으로 **자동 롤백**.
- 한 번 적용하면 영속된다(평소 배포는 task definition만 교체, 이 설정은 안 건드림 → 드리프트 없음).

> CI로 멱등 적용: `.github/workflows/zero-downtime-config.yml`(workflow_dispatch)이 위 명령을 수행한다.
> OIDC 역할의 기존 `ecs:UpdateService` 권한으로 충분 — 추가 IAM 불필요.

### (선택) 타깃그룹 드레이닝·헬스체크 단축 — 교체 *속도* 최적화

다운타임 원인은 아니지만 배포 체감 속도를 줄인다. **`elasticloadbalancing` 권한이 필요**하므로
GitHub OIDC 역할(`githubActionsDeployRole`)엔 없다 — 적용하려면 먼저 권한을 추가하거나 CloudShell에서 1회 수행.

```bash
TG_ARN=$(aws ecs describe-services --cluster $APP-cluster --services $APP-service \
  --query 'services[0].loadBalancers[0].targetGroupArn' --output text --region $AWS_REGION)

# 연결 드레이닝 300s → 60s
aws elbv2 modify-target-group-attributes --target-group-arn $TG_ARN \
  --attributes Key=deregistration_delay.timeout_seconds,Value=60 --region $AWS_REGION

# 헬스체크 간격 30s → 15s (새 태스크가 더 빨리 트래픽 수신)
aws elbv2 modify-target-group --target-group-arn $TG_ARN \
  --health-check-interval-seconds 15 --healthy-threshold-count 2 --region $AWS_REGION
```

CI 역할로 위를 자동화하려면 `githubActionsDeployRole` 정책에 추가:
`elasticloadbalancing:DescribeTargetGroups`, `elasticloadbalancing:ModifyTargetGroup`,
`elasticloadbalancing:ModifyTargetGroupAttributes` (Resource는 해당 TG ARN 권장).

---

## 12-1b. ECS 오토스케일링 (홍보 전 서버 용량 게이트)

무중단 배포(§12-1)는 *배포 중* 가용성을 지키지만, 평상시 트래픽이 몰리면 단일 태스크(`desired=1`)가
CPU 100%를 쳐 그대로 장애가 된다(자동 확장 없음). 홍보로 한순간에 유입되면 특히 위험하다.
Application Auto Scaling을 붙여 **상시 2태스크(단일 장애점 제거) + 부하 시 최대 4태스크 자동 확장**으로 만든다.
(배경·병목 분석: plan.md "홍보 전 선수과정 — 서버 용량 보강".)

```bash
RESOURCE_ID="service/$APP-cluster/$APP-service"   # service/<클러스터 이름>/<서비스 이름>

# 1) 스케일 대상 등록: desired count를 2~4 범위로
aws application-autoscaling register-scalable-target \
  --service-namespace ecs --resource-id "$RESOURCE_ID" \
  --scalable-dimension ecs:service:DesiredCount \
  --min-capacity 2 --max-capacity 4 --region $AWS_REGION

# 2) target-tracking 정책: 평균 CPU 70% 목표
aws application-autoscaling put-scaling-policy \
  --service-namespace ecs --resource-id "$RESOURCE_ID" \
  --scalable-dimension ecs:service:DesiredCount \
  --policy-name booktimer-cpu70-target-tracking \
  --policy-type TargetTrackingScaling \
  --target-tracking-scaling-policy-configuration \
    "TargetValue=70.0,PredefinedMetricSpecification={PredefinedMetricType=ECSServiceAverageCPUUtilization}" \
  --region $AWS_REGION
```

- `min=2` → 한 태스크가 죽어도 서비스 유지 + 평소 부하 분산. `max=4` → **순간 최대 4배 컴퓨트 요금**(예산 $50 인지).
- target-tracking은 CPU가 70%를 넘으면 scale-out, 여유로우면 scale-in 한다(기본 cooldown 300초). 더 민감/보수적으로
  바꾸려면 위 설정에 `ScaleOutCooldown`/`ScaleInCooldown`을 더한다.
- 한 번 적용하면 서비스에 영속된다(배포는 task definition만 교체 → 드리프트 없음).

> CI로 멱등 적용: `.github/workflows/autoscaling-config.yml`(workflow_dispatch)이 위를 수행하고 before/after를 출력한다.
> **단, OIDC 역할(`githubActionsDeployRole`)에 권한 추가가 선결**이다 — §12-1 무중단 배포는 `ecs:UpdateService`로
> 충분했지만 오토스케일링은 아니다(target-tracking이 CloudWatch 알람을 자동 생성하기 때문):

```bash
cat > /tmp/gh-autoscaling.json <<JSON
{ "Version": "2012-10-17", "Statement": [
  { "Effect": "Allow", "Action": [
      "application-autoscaling:RegisterScalableTarget",
      "application-autoscaling:DeregisterScalableTarget",
      "application-autoscaling:DescribeScalableTargets",
      "application-autoscaling:PutScalingPolicy",
      "application-autoscaling:DescribeScalingPolicies",
      "application-autoscaling:DeleteScalingPolicy",
      "cloudwatch:PutMetricAlarm","cloudwatch:DescribeAlarms","cloudwatch:DeleteAlarms"
    ], "Resource": "*" }
] }
JSON
aws iam put-role-policy --role-name githubActionsDeployRole \
  --policy-name booktimer-autoscaling --policy-document file:///tmp/gh-autoscaling.json
```

> ⚠️ 첫 `register-scalable-target` 시 service-linked role `AWSServiceRoleForApplicationAutoScaling_ECSService`가
> 없으면 자동 생성을 시도하는데, 워크플로 OIDC 역할엔 그 생성 권한이 없어
> `ValidationException: User is missing ... iam:CreateServiceLinkedRole`로 **실패한다**(BookTimer 실제 첫 실행에서 발생, T-045).
> **권장 해결 = CloudShell에서 그 role을 직접 1회 생성**(워크플로 역할엔 IAM 생성 권한을 안 줘 최소권한 유지 — 한 번
> 만들면 이후엔 이미 존재해 워크플로가 생성 시도조차 안 한다):
>
> ```bash
> aws iam create-service-linked-role --aws-service-name ecs.application-autoscaling.amazonaws.com
> # 이미 있으면 "has been taken" 에러가 나는데 무시(있으면 그걸로 충분).
> ```
>
> (대안: 워크플로 역할 정책에 `iam:CreateServiceLinkedRole`을 더해도 되지만, OIDC 역할에 IAM 쓰기 권한을 주는
> 셈이라 위 직접 생성이 깔끔하다.) 생성 후 워크플로 재실행 → before/after describe로 Min2/Max4/CPU70 확인.

### 검증

```bash
# 적용 확인(스케일 타깃·정책)
aws application-autoscaling describe-scalable-targets \
  --service-namespace ecs --resource-ids "$RESOURCE_ID" --region $AWS_REGION

# 태스크가 2개로 늘었는지
aws ecs describe-services --cluster $APP-cluster --services $APP-service \
  --query 'services[0].{desired:desiredCount,running:runningCount}' --region $AWS_REGION
```

부하를 줘 실제 scale-out(2→3→4)·latency 곡선을 보려면 `load-test/booktimer-load.js`(k6) 사용. ⚠️ 운영 대상이라
저부하부터 — 스크립트 상단 주의사항 참고.

---

## 12-2. 카카오 책 검색(REST API 키) 연동

웹 · 앱 · 공부 서재의 책 검색과 앱 바코드 조회는 카카오(다음) 책 검색 API(`https://dapi.kakao.com/v3/search/book`)를
쓴다(`KakaoBookSearchClient`). 2026-11-03에 알라딘 OpenAPI 종료(2026-10-30)로 교체했다(T-278). 앱은
`BOOKTIMER_KAKAO_REST_API_KEY` 환경변수를 읽고(`@Value("${booktimer.kakao.rest-api-key:not-configured}")`),
키를 `Authorization: KakaoAK <키>` 헤더로만 보낸다(URL · 로그에 없다).

- 키가 없으면 웹 책장은 검색 폼 대신 수동 입력으로 폴백하고, `GET /api/books/search`는 **503 + 평문**
  「책 검색이 지금 안 돼요 — 잠시 뒤 다시 찾아 주세요」다. 카카오 HTTP 오류 · 시간 초과 · 이상한 응답도 같다 —
  장애를 「0건」으로 삼키지 않는다.
- 카카오는 장르 · 구매 링크 · 베스트셀러를 주지 않는다. 이미 담긴 알라딘 책의 링크 · 장르는 그대로다.

### ① REST API 키 발급 (외부, 1회)
카카오 디벨로퍼스(<https://developers.kakao.com>) → 내 애플리케이션 → 검색 전용 앱(「책생글 책 검색」 —
로그인 앱과 분리) → 앱 키의 **REST API 키**.

### ② SSM에 키 저장 (배포보다 먼저!)
`deploy/render-env.sh`의 `SECRET_MAP`(`[KAKAO_REST_API_KEY]=BOOKTIMER_KAKAO_REST_API_KEY`)에 있는 파라미터가
SSM에 없으면 배포가 멈춘다. 따라서 **반드시 먼저** 만든다(PowerShell — Git Bash면 앞에 `MSYS_NO_PATHCONV=1`):
```bash
aws ssm put-parameter --profile booktimer --region ap-northeast-2 \
  --name /booktimer/KAKAO_REST_API_KEY --type SecureString --value '<카카오 REST API 키>'
```

### ③ 배포 · 확인
②가 끝난 뒤 main에 배포가 돌면 `render-env.sh`가 `.env`에 키를 넣고 **검색이 라이브로 활성화**된다.
확인: `/books`에서 「데미안」 검색 결과가 나오면 성공. 503 문구가 보이면 키 · SSM 값을 의심한다.

> 로컬에서 테스트하려면 `BOOKTIMER_KAKAO_REST_API_KEY=<키>`를 환경변수로 주고 `bootRun`.
> 옛 SSM `/booktimer/ALADIN_TTB_KEY`는 더 읽지 않는다(지워도 무해).

---

## 12-3. Gemini 키 연동 — 책BTI + 공부 AI 일정

이 키를 쓰는 곳이 **둘**이다(2026-09-08~).

| 기능 | 어댑터 | 모델 프로퍼티 | 키 없을 때 |
|---|---|---|---|
| 책BTI 독서 성향 서술 | `GeminiReadingPersonalityNarrator` | `booktimer.llm.model` (기본 `gemini-2.5-flash`) | 서술을 끄고 **사실만 표시** |
| **「공부」 AI 일정 생성** | `GeminiStudyPlanner` | **`booktimer.llm.plan-model`** (기본 `gemini-2.5-flash`) | 「AI 기능이 꺼져 있어요」(503) |

앱은 `BOOKTIMER_LLM_API_KEY` 환경변수를 읽는다(`@Value("${booktimer.llm.api-key:not-configured}")`).
키가 없어도 화면·캐시·콜드스타트는 정상 동작하고, 키가 들어오면 둘 다 라이브로 켜진다.

⚠️ **모델 프로퍼티가 둘로 갈려 있다** — `BOOKTIMER_LLM_MODEL`을 바꿔도 **일정은 안 바뀐다**(일정은
`BOOKTIMER_LLM_PLAN_MODEL`). 일정은 출력이 90항목까지 가서 성향 서술(2,048토큰)과 요구가 달라 일부러
분리했다. 한쪽만 갈아 끼우고 「반영이 안 된다」로 헤매지 않도록 여기 적어 둔다.

⚠️ **둘이 같은 키의 쿼터를 공유한다** — 한쪽에서 429가 나면 다른 쪽도 굶는다.

### ① API 키 발급 (외부, 1회)
1. <https://aistudio.google.com/> → Google 계정 로그인 → **"Get API key" → "Create API key"**.
2. 발급된 키(`AIza...` 또는 신형 `AQ....`) 복사. 무료 티어로 시작 가능(분당 요청 제한 있음).
   > 신형 `AQ.` 키는 헤더 인증이 막혀 있다 — 아래 "AQ 키 주의(T-037)" 참고. 어댑터는 호환되게 호출한다.
> ⚠️ **무료 티어는 프롬프트가 모델 개선에 쓰일 수 있다. 이 위험 평가는 2026-09-08에 바뀌었다.**
> 옛 문장은 「프롬프트엔 집계된 사실(장르명·저자명·권수)만 들어가고 원문/PII는 없다」였는데, 그날
> **AI 일정 생성이 이 키로 옮겨오면서 사용자가 직접 친 자유 텍스트**(주제 + 범위, 최대 4,000자)가
> 실리게 됐다. 학습 데이터가 될 수 있는 것의 **종류가 바뀐 것**이다.
>
> ✅ **2026-09-09 확인·해소**: 운영 키는 그때까지 **무료 티어**였고, 그날 **유료 전환**했다(25,000원 선충전).
> 유료 티어는 전송 내용을 학습에 쓰지 않고 정책 위반 탐지 목적으로만 제한 기간 보관한다. 처리방침 6-2의
> 보유·이용 기간 항목을 그 사실로 고쳐 적었고, **무료 티어였던 기간에 대한 안내 한 줄**도 함께 넣었다
> (같은 날 개정). 확인 경로: <https://aistudio.google.com/> → API key → 연결된 Google Cloud 프로젝트의 결제 설정.
>
> ⚠️ **자동 충전은 꺼 두었다.** 잔액이 마르면 호출이 막히는데, 그때 어댑터가 429를 받으면
> 「AI 이용량이 한도에 닿았어요」, 403이면 「일정을 만들지 못했어요」로 접는다(둘 다 원인을 로그에 남긴다 —
> `GeminiStudyPlanner.errorReasonOf`). **429가 유력하다** — 공식 문서는 상태 코드를 명시하지 않지만 개발자
> 포럼의 실사용 보고는 일관되게 `429 RESOURCE_EXHAUSTED` · 「Your prepayment credits are depleted」다.
> 확정은 그날의 로그가 준다. 소진 속도 가늠(실측 토큰 기준): 일정 ≈ 11.96원/회, 성향 ≈ 7.42원/회 →
> 전역 상한 50회/일을 다 쓰면 약 41일, 현실적인 5회/일이면 400일대.

### ①-2 결제 구조와 예산 알림 (2026-09-09 설정 완료)

콘솔 실측으로 확인한 구조 — **결제 수단이 두 갈래**다.

| | |
|---|---|
| 결제 계정 | `0192B7-71DAC8-63B9CB` · 프로젝트 **BookTimer**(`booktimer-498203`) 하나 |
| 등급 | **Tier 1 · 선불** (유료 전환 확인됨) |
| 선불 — AI Studio | 크레딧 **₩25,000**(2026-09-08 충전) · **자동 충전 사용 중지** · ⚠️ **구매일로부터 1년 후 만료 = 2027-09-08** |
| 후불 — Google Cloud 서비스 | 미결제 ₩0 (활성 상태) |

✅ **후불로 넘어가지 않는다 — 무료 등급으로 강등되지도 않는다** (2026-09-09 공식 문서 확인).
선불 크레딧은 Gemini API 사용에만 묶여 있어(「strictly locked to Gemini API usage」) 소진되면
**그 결제 계정이 지불하던 모든 Gemini API 서비스가 즉시 멈춘다**. 화면의 「후불 — Google Cloud 서비스」는
이름 그대로 **다른 서비스용**이라 Gemini 요금이 카드로 새지 않는다. 그래서 **후불을 끌 필요가 없다**
(끄는 방법도 결제 계정 폐쇄뿐이라, 껐다면 선불 크레딧까지 함께 죽었을 것이다).

> 함께 확인된 쪽이 더 중요하다 — **「Your projects aren't automatically downgraded to the Free Tier.」**
> 강등되는 구조였다면 잔액이 마르는 날부터 전송 내용이 다시 모델 학습에 쓰여 **처리방침 6-2의
> 「유료 등급이라 학습에 사용하지 않습니다」가 거짓이 됐을 것**이다. 그 경로는 없다.
>
> 출처: <https://ai.google.dev/gemini-api/docs/billing> (크레딧 만료 「12 months after their purchase date」도
> 같은 문서 — 콘솔 표시 2027-09-08과 일치)

**걸어 둔 예산** (결제 → 예산 및 알림):

| 항목 | 값 |
|---|---|
| 이름 | `Gemini 선불 크레딧 소진 경보` |
| 방식 | **알림만** (지출 한도 적용 아님 — 한도로 막으면 기능이 예고 없이 죽는다) |
| 기간 | **맞춤(기간 설정)** `2026-09-08` ~ `2027-09-08` |
| 금액 | 지정한 금액 **₩25,000** |
| 임계값 | **50% · 90% · 100%**, 기준 「실제 지출」 |
| 크레딧 차감 | **10개 전부 해제** |

**기본값에서 바꾼 둘이 핵심이다 — 둘 다 「경보가 안 울리는 쪽」으로 고장 나는 기본값이었다.**

1. **기간을 「월별」 → 「맞춤」으로.** 월별은 매달 0부터 다시 세므로 ₩25,000(≈400일치)은 **영영 50%에
   안 닿는다.** 종료일은 크레딧 만료일과 맞췄다.
2. **크레딧 차감 체크 10개를 전부 껐다.** 켜져 있으면 「총비용에서 선택한 크레딧을 뺀 금액」으로 산정하는데,
   선불 크레딧으로 지불된 사용액이 그 차감에 걸리면 **예산이 영영 ₩0으로 보인다.** 끄면 총사용액 기준이라
   틀려도 「좀 일찍 울리는」 안전한 방향이다. 목록에 `사용한 크레딧 없음`으로 표시되면 반영된 것이다.

⚠️ **비용 반영은 최대 24시간 지연된다**(콘솔 명시). 알림이 하루 늦을 수 있으나, 전역 상한 50회/일이
하루 지출을 약 600원으로 묶어 실질 위험은 없다.

### ② SSM에 키 저장 (배포보다 먼저!)
ECS `secrets`는 태스크 시작 시 SSM에서 **필수로** 당겨오므로, 파라미터가 없으면 새 태스크가 기동 실패한다(T-011).
**반드시 먼저** 만든다. CloudShell에서:
```bash
aws ssm put-parameter --name /booktimer/LLM_API_KEY \
  --value "AIza본인키여기" --type SecureString --region $AWS_REGION
# 갱신(재발급/회전) 시엔 --overwrite 추가
```
> 기본 KMS(aws/ssm) 암호화면 실행역할의 기존 `ssm:GetParameters`(/booktimer/*)로 복호화된다(추가 권한 불필요).
> 키 값은 셸 명령에 평문으로 남으니(히스토리) 노출되면 AI Studio에서 폐기→재발급 후 `--overwrite`로 교체한다.

### ③ task-definition에 시크릿 참조 + 배포
`deploy/task-definition.json`의 `secrets`에 추가돼 있다:
```json
{ "name": "BOOKTIMER_LLM_API_KEY", "valueFrom": ".../parameter/booktimer/LLM_API_KEY" }
```
②가 끝난 뒤 main에 배포가 돌면 새 태스크가 키를 주입받아 **성향 서술이 라이브로 활성화**된다.
확인: `/personality`에서 책이 임계(5권) 이상일 때 서술 문단이 뜨면 성공(폴백 문구가 아니라). 안 뜨면
`aws logs tail /ecs/booktimer --follow --region $AWS_REGION`로 "Gemini 서술 생성 실패" 로그 확인(키 오타·모델명·rate limit).

### (선택) 모델 변경
기본은 `gemini-2.5-flash`(`@Value("${booktimer.llm.model:gemini-2.5-flash}")`). 코드 수정 없이 바꾸려면
`BOOKTIMER_LLM_MODEL`을 env로 주입한다(예: `gemini-2.0-flash`). 평문이라 SSM SecureString이 아니라
task-definition `environment`에 둬도 된다.

### ⚠️ AQ 키 주의 — 인증은 `?key=` 쿼리파라미터 (T-037)
Google이 2026년 들어 API 키를 구형 `AIza…`(Traffic key)에서 신형 `AQ.…`(Authentication key)로 옮기는 중인데,
**일부 계정은 `AQ.` 키만 발급**된다. 이 `AQ.` 키는 `x-goog-api-key` 헤더로 보내면
`401 ACCESS_TOKEN_TYPE_UNSUPPORTED`로 거부되고, `Authorization: Bearer`도 401(UNAUTHENTICATED)이다.
**`?key=…` 쿼리파라미터 방식만 통한다.** 어댑터는 이 방식으로 호출하므로 `AIza`·`AQ.` 둘 다 동작한다.
키 검증(CloudShell): `curl -s "https://generativelanguage.googleapis.com/v1beta/models?key=본인키&pageSize=1"`
→ 모델 목록 JSON이 나오면 정상. (헤더로 테스트하면 AQ 키는 멀쩡해도 실패하니 헷갈리지 말 것.)

> 로컬 테스트: `BOOKTIMER_LLM_API_KEY=AIza...`를 환경변수로 주고 `bootRun`.

---

## 12-4. 공부 화면 AI(Claude) 키 연동

웹 `/study`의 **백지복습 분석·사진 전사**는 Claude API(`anthropic-java`)를 쓴다. 앱은
`BOOKTIMER_CLAUDE_API_KEY`를 읽어(`@Value("${booktimer.claude.api-key:not-configured}")`), 없으면 어댑터가
**클라이언트를 만들지도 않고** 화면은 「AI 기능이 꺼져 있어 저장만 됩니다」로 폴백한다. 즉 키가 없어도
글쓰기·저장·달력은 정상이다.

⚠️ **AI 일정 생성은 2026-09-08부터 이 키를 쓰지 않는다** — Gemini로 옮겨가 `BOOKTIMER_LLM_API_KEY`가
게이트다(§12-3). 즉 **Claude 키를 지워도 일정은 멀쩡하고, 반대로 일정이 안 되면 여기가 아니라 §12-3을
본다.** 아래 「AI 문 3종」 중 일정 3회분의 상한 카운터(`StudyAiUsage.Kind.PLAN`)와 승인 게이트는 그대로지만,
**키·모델·요금은 Gemini 쪽**이다.

⚠️ **키 소비의 실질 분모는 「관리자가 승인한 사용자 수」다** — AI 문 3종은 `/admin`의 「AI 기능 승인」에서
켜 준 사람만 쓸 수 있고(관리자 본인 포함, 우회 없음), 그 위에 하루 상한(분석 1 · 전사 3 · 일정 3)이 걸린다.

⚠️ **원가 상한** — 공부 분석 · 사진 읽기도 글쓰기 AI와 같은 전역 월 원가 상한(`booktimer.ai.monthly-budget-usd`,
기본 $100, UTC 달)에 든다. 다 차면 두 탭 Claude AI가 한국 시간 다음 달 1일 09:00까지 503. 이번 달 누적은
`ai_spend_month` 한 줄(`prod-db-query.sh`로 읽기). **이 값은 SSM으로 못 바꾼다** — `render-env.sh`가 `SECRET_MAP`에
있는 SSM 파라미터만 `.env`에 쓰고 배포마다 `.env`를 통째로 새로 쓰므로, SSM에 넣어도 무시되고 서버에서 `.env`를
손으로 고쳐도 다음 배포가 덮어쓴다(전역 하루 상한 `BOOKTIMER_STUDY_AI_DAILY_CAP`도 같다). 사고 때 당장 멈추려면
① Console → API Keys에서 이 키를 끈다(또는 지운다) — 즉시 · 배포 없음. 두 탭의 호출이 인증 실패로 503이 되고 키
감시가 DOWN 메일을 낸다(이때는 정상 신호다) ② 길게 끌 거면 SSM `/booktimer/CLAUDE_API_KEY`를 `not-configured`로
덮어쓰고(`--overwrite`) 재배포한다 — 아래 ②의 끝 인용대로 두 탭이 「꺼져 있어요」로 폴백한다.

### ① API 키 발급 (외부, 1회)
<https://console.anthropic.com/> → **API Keys → Create Key**. 발급된 `sk-ant-api03-…`를 복사한다.
결제 수단이 등록돼 있어야 호출이 된다(무료 티어 없음). 원가 가늠은 설계 §6 「비용·남용 가드」.

### ② SSM에 파라미터 저장 (배포보다 **먼저**!)
`deploy/render-env.sh`의 `SECRET_MAP`에 `[CLAUDE_API_KEY]=BOOKTIMER_CLAUDE_API_KEY`가 들어 있어,
**SSM에 이 파라미터가 없으면 배포 스크립트가 누락으로 `exit 1`** 한다(빈 값으로 조용히 뜨지 않게 하는 설계).
그러니 머지·배포 **전에** 만든다:
```bash
MSYS_NO_PATHCONV=1 aws ssm put-parameter --name /booktimer/CLAUDE_API_KEY \
  --value "sk-ant-api03-본인키" --type SecureString \
  --profile booktimer --region ap-northeast-2
# 갱신(재발급/회전) 시엔 --overwrite 추가
```
> ⚠️ Git Bash에서 `/booktimer/...`는 MSYS 경로 변환에 걸려 `C:/Program Files/Git/booktimer/...`로 바뀐다 —
> 위처럼 `MSYS_NO_PATHCONV=1`을 꼭 얹는다(안 그러면 「없는 파라미터」로 오판한다).
>
> 아직 키를 안 넣을 거면 값 `not-configured`로 만들어 두면 된다 — 배포는 통과하고 앱은 폴백으로 뜬다.
> 그러면 키 감시가 DOWN을 낸다(uptime 「Probe Claude key」 빨강 · 메일) — 키를 일부러 끌 땐 그 단계도 지운다.

확인:
```bash
MSYS_NO_PATHCONV=1 aws ssm get-parameter --name /booktimer/CLAUDE_API_KEY \
  --profile booktimer --region ap-northeast-2 --query Parameter.Name --output text
bash deploy/tests/test-render-env.sh   # SECRET_MAP 매핑 회귀 가드
```

### ③ 배포 후 확인
승인된 계정으로 `/study` → 백지복습에 글을 쓰고 「저장하고 분석」. 정리·빠진 곳·내일 풀 문제가 뜨면 성공.
안 되면 서버 로그의 `claude analyze …ms`(성공 시 지연·캐시 토큰) 또는 `Claude 분석 실패: …`를 본다.

### ④ 감시
서버가 10분마다(첫 회 기동 1분 뒤) 무료 문(`GET /v1/models`)으로 키를 재고, 거절이 두 번 잇달면
`/api/public/status/claude-key`가 503 → uptime 「Probe Claude key」가 빨개져 메일이 온다(T-281).
배포 · 키 교체 뒤 2분 안에 서버 로그에 `claude-key-probe UP`이 한 줄 남는다. 거절이면 `claude-key-probe fail http=401`
→ 10분 뒤 `claude-key-probe DOWN http=401`(① 새 키 → ② `--overwrite` → 재배포). `DOWN no-key`는 SSM 값이 비었다는 뜻이다.
크레딧 소진은 이 감시가 못 본다.

### ⑤ 금지 — 운영에서 `ANTHROPIC_LOG`를 켜지 않는다
Claude SDK(`anthropic-java`)는 env `ANTHROPIC_LOG`(`error` · `info` · `debug`)가 있으면 자체 로그를 stderr로 낸다.
운영 `.env` · `compose.prod.yaml` · SSM 어디에도 넣지 않는다. Claude 장애를 조사할 때도 켜지 않는다.
- **키가 샌다**: 키에 헤더에 못 싣는 글자(폭 없는 공백 같은 붙여넣기 실수)가 섞이면 SDK가 실패 줄
  `<-- !! IllegalArgumentException: … in X-Api-Key value: <키>`를 그대로 찍는다. 요청 헤더 줄은 가리지만
  실패 줄은 안 가린다(2026-12-05 리뷰 재현). 우리 어댑터 로그는 예외 클래스 이름만 남기지만, 이 길은 우리 코드 밖이다.
- **사용자 글이 샌다**: `debug`는 요청 본문 — 백지복습 글 · 필기 · 책에서 건진 문장 — 을 그대로 찍는다.
- 조사는 우리 로그(`claude analyze …ms` · `Claude … 실패: <예외 이름>` · `claude-key-probe …`)로 한다.
  더 필요하면 로컬에서 버리는 키로만 켠다.

### (선택) 모델 변경
기본은 `claude-sonnet-5`(`@Value("${booktimer.claude.model:claude-sonnet-5}")`). 코드 수정 없이 바꾸려면
`BOOKTIMER_CLAUDE_MODEL`을 env로 준다(평문이라 SecureString이 아니어도 된다).

> 로컬 테스트: 시험 전용 키를 레포 밖 `~/.booktimer/local.properties`에 `booktimer.claude.api-key=…` 한 줄로 두고 `./gradlew bootRun`
> (local 프로필이 `application-local.properties`의 `spring.config.import`로 읽는다 — 2026-12-14 시험 환경).
> 명령줄(`BOOKTIMER_CLAUDE_API_KEY=… ./gradlew bootRun`)에 키를 적지 않는다 — 셸 기록 · 대화 기록에 남는다.
> (관리자 화면이 필요하면 `BOOKTIMER_ADMIN_LOGIN_IDS=testid`도 함께.)

---

## Phase 2에서 쓸 GitHub Secrets (미리 메모)

CI/CD 워크플로(다음 단계)에서 저장소 Settings → Secrets에 등록할 값:

| Secret | 값 |
|---|---|
| `AWS_REGION` | `ap-northeast-2` |
| `AWS_DEPLOY_ROLE_ARN` | `arn:aws:iam::<ACCOUNT_ID>:role/githubActionsDeployRole` |
| `ECR_REPOSITORY` | `booktimer` |
| `ECS_CLUSTER` | `booktimer-cluster` |
| `ECS_SERVICE` | `booktimer-service` |

> DB 시크릿은 SSM에 있으므로 GitHub엔 넣지 않는다(태스크 실행역할이 SSM에서 읽음).

---

## 💸 Teardown (다 써본 뒤 — 과금 중단)

생성 역순으로:

```bash
aws ecs update-service --cluster $APP-cluster --service $APP-service --desired-count 0 --region $AWS_REGION
aws ecs delete-service --cluster $APP-cluster --service $APP-service --force --region $AWS_REGION
aws elbv2 delete-listener --listener-arn <LISTENER_ARN> --region $AWS_REGION
aws elbv2 delete-load-balancer --load-balancer-arn $ALB_ARN --region $AWS_REGION
aws elbv2 delete-target-group --target-group-arn $TG_ARN --region $AWS_REGION
aws ecs delete-cluster --cluster $APP-cluster --region $AWS_REGION
aws rds delete-db-instance --db-instance-identifier $APP-db --skip-final-snapshot --region $AWS_REGION
aws ecr delete-repository --repository-name $APP --force --region $AWS_REGION
aws logs delete-log-group --log-group-name /ecs/$APP --region $AWS_REGION
# SSM 파라미터, 보안그룹, IAM 역할/정책도 정리
```

> **ALB·RDS·Fargate가 주 과금원** — 이 셋만 지워도 대부분 멈춘다. 콘솔 Billing에서 확인.
